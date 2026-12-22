import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createAuditWriter } from "../audit";
import { createSqlAuditStore, SQL_DDL_EXTRA, type SqlTx } from "../sql-audit";

/** PGlite stands in for Prisma's raw API. Never touches a real database. */
function adapter(pg: PGlite): SqlTx {
  const q = async (c: Pick<PGlite, "query">, sql: string, v: unknown[]) => (await c.query(sql, v)).rows;
  const mk = (c: Pick<PGlite, "query">) => ({
    $queryRawUnsafe: (sql: string, ...v: unknown[]) => q(c, sql, v) as Promise<never>,
    $executeRawUnsafe: async (sql: string, ...v: unknown[]) => { await c.query(sql, v); return 0; },
  });
  return { ...mk(pg), $transaction: (fn) => pg.transaction((tx) => fn(mk(tx))) };
}

describe("SQL audit store (PGlite)", () => {
  let pg: PGlite; let db: SqlTx;
  beforeAll(async () => {
    pg = new PGlite();
    await pg.exec(`CREATE TABLE audit_log (id BIGSERIAL PRIMARY KEY, actor_id UUID, actor_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT,
      before JSONB, after JSONB, reason TEXT, ip_hash TEXT, user_agent TEXT, impersonator_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await pg.exec(SQL_DDL_EXTRA);
    db = adapter(pg);
  });

  it("persists, filters, scrubs secrets and keeps a verifiable chain across JSONB round trips", async () => {
    const w = createAuditWriter(createSqlAuditStore(db));
    await w.record({ actorId: "11111111-1111-4111-8111-111111111111", action: "billing.provider.key.set", target: { type: "payment_provider", id: "stripe" }, before: { z: 1, a: { y: 2, b: 3 } }, after: { apiKey: "sk_live_x", n: 5 }, reason: "rotate", ip: "203.0.113.9" });
    await w.recordSensitiveRead({ actorId: "own_1", action: "users.export", target: { type: "user_export", id: "csv:3" } });
    await w.recordDenied({ actorId: "anonymous", action: "denied:users.read", target: { type: "route", id: "users.read" } });
    const rows = await w.list();
    expect(rows.map((r) => r.kind)).toEqual(["denied", "sensitive_read", "write"]);
    expect(JSON.stringify(rows)).not.toContain("sk_live_x");
    expect((await w.list({ actorId: "own_1" })).length).toBe(1);
    expect(await w.verify()).toBe(true);
    const ip = await pg.query<{ ip_hash: string }>("SELECT ip_hash FROM audit_log WHERE ip IS NOT NULL");
    expect(ip.rows[0]!.ip_hash).toHaveLength(32);
  });
  it("detects a tampered row", async () => {
    const w = createAuditWriter(createSqlAuditStore(db));
    await pg.exec("UPDATE audit_log SET reason = 'edited' WHERE id = 1");
    expect(await w.verify()).toBe(false);
  });
  it("concurrent writers keep one linear chain", async () => {
    const pg2 = new PGlite();
    await pg2.exec(`CREATE TABLE audit_log (id BIGSERIAL PRIMARY KEY, actor_id UUID, actor_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, before JSONB, after JSONB, reason TEXT, ip_hash TEXT, user_agent TEXT, impersonator_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
    await pg2.exec(SQL_DDL_EXTRA);
    const w = createAuditWriter(createSqlAuditStore(adapter(pg2)));
    await Promise.all(Array.from({ length: 8 }, (_, i) => w.record({ actorId: "a", action: `x${i}`, target: { type: "t", id: String(i) } })));
    expect(await w.verify()).toBe(true);
    expect((await w.list({ limit: 50 })).length).toBe(8);
  });
});
