import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { configureAdmin } from "../configure";
import { aiConsole, billingReads } from "../facades";
import { authorize } from "../guard";
import { createAdminRuntime, resetAdminRuntime } from "../runtime";
import { createAdminReal } from "../real";
import { SQL_DDL_EXTRA, type SqlTx } from "../sql-audit";

/** PGlite stands in for the Prisma client (raw API). Stubs mimic the announced peer signatures; nothing real is called. */
function prismaLike(pg: PGlite): SqlTx {
  const mk = (c: Pick<PGlite, "query">) => ({
    $queryRawUnsafe: async (sql: string, ...v: unknown[]) => (await c.query(sql, v)).rows as never,
    $executeRawUnsafe: async (sql: string, ...v: unknown[]) => { await c.query(sql, v); return 0; },
  });
  return { ...mk(pg), $transaction: (fn) => pg.transaction((tx) => fn(mk(tx))) };
}
const OWNER = { id: "s1", userId: "own_1", anonymousId: null, roles: ["owner"], twoFactorVerified: true, expiresAt: "2099-01-01T00:00:00Z" };

describe("configureAdmin", () => {
  let pg: PGlite; const calls: string[] = [];
  beforeEach(async () => {
    calls.length = 0;
    pg = new PGlite();
    await pg.exec(`CREATE TABLE audit_log (id BIGSERIAL PRIMARY KEY, actor_id UUID, actor_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, before JSONB, after JSONB, reason TEXT, ip_hash TEXT, user_agent TEXT, impersonator_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE advisor_assignment (id SERIAL PRIMARY KEY, advisor_id UUID, student_id UUID, status TEXT, ended_at TIMESTAMPTZ);
      CREATE TABLE role (id UUID PRIMARY KEY, key TEXT); CREATE TABLE user_role (user_id UUID, role_id UUID);`);
    await pg.exec(SQL_DDL_EXTRA);
    resetAdminRuntime(createAdminRuntime({ users: 20 }));
  });

  const accounts = () => ({
    getSession: async () => OWNER,
    getAccessSubject: async () => ({ userId: "own_1", roles: ["owner"], authenticatedAt: new Date().toISOString(), twoFactorVerified: true }),
    forceLogout: async (id: string, reason: string) => { calls.push(`logout:${id}:${reason}`); },
  });

  it("without a db it stays in memory and says what is missing", async () => {
    const r = await configureAdmin({ db: null, apis: {} });
    expect(r.audit).toBe("memory");
    expect(r.missing.join()).toContain("db");
  });

  it("persists audit rows to SQL, uses the accounts session, and real AdminApi.can/audit work", async () => {
    const db = prismaLike(pg);
    const r = await configureAdmin({ db, apis: { accounts: accounts() } });
    expect(r).toMatchObject({ audit: "sql", facts: "sql", session: "accounts" });
    const api = createAdminReal();
    expect(await api.can({ userId: "own_1", anonymousId: null, roles: ["owner"] }, "users.read")).toBe(true);
    expect(await api.can({ userId: "x", anonymousId: null, roles: ["student"] }, "users.read")).toBe(false);
    await api.audit.record({ actorId: "own_1", action: "x.y", target: { type: "t", id: "1" } });
    expect((await pg.query("SELECT count(*)::int AS n FROM audit_log")).rows[0]).toEqual({ n: 1 });
    const ctx = await authorize("users.read");
    expect(ctx.actor.userId).toBe("own_1");
  });

  it("assignment and role facts come from SQL", async () => {
    const A = "11111111-1111-4111-8111-111111111111", S = "22222222-2222-4222-8222-222222222222";
    await pg.query("INSERT INTO advisor_assignment (advisor_id, student_id, status) VALUES ($1,$2,'active')", [A, S]);
    await configureAdmin({ db: prismaLike(pg), apis: { accounts: accounts() } });
    const api = createAdminReal();
    const advisor = { userId: A, anonymousId: null, roles: ["advisor"] } as never;
    expect(await api.can(advisor, "advisor.read_assigned", { type: "student", id: S })).toBe(true);
    expect(await api.can(advisor, "advisor.read_assigned", { type: "student", id: "33333333-3333-4333-8333-333333333333" })).toBe(false);
  });

  it("services call the real accounts port when present", async () => {
    await configureAdmin({ db: null, apis: { accounts: accounts() } }); // memory users: this checks the port, the SQL users are covered in server/__tests__/admin-writes
    const rt = (await import("../runtime")).getAdminRuntime();
    const ctx = await authorize("users.force_logout" as never, undefined, { reason: "suspected takeover" });
    await rt.users.forceLogout(ctx, { userId: "usr_1", reason: "suspected takeover" });
    expect(calls).toEqual(["logout:usr_1:suspected takeover"]);
  });

  it("AI and billing facades map the real shapes; fall back to demo without them", async () => {
    const rt = (await import("../runtime")).getAdminRuntime();
    expect(aiConsole(rt).source).toBe("demo");
    expect(billingReads(rt).source).toBe("demo");
    const ai = {
      listModels: async () => [{ id: "m1", provider: "anthropic", providerModelId: "claude", displayName: "M1", priceInPerMTokMicroUsd: 1, priceOutPerMTokMicroUsd: 2, status: "active", capabilities: { tools: true } }],
      listRouteVersions: async (t: string) => (t === "chat.main" ? [{ taskKey: "chat.main", version: 3, status: "active", config: { primaryModelId: "m1", fallbackModelIds: [] } }, { taskKey: "chat.main", version: 4, status: "draft", config: { primaryModelId: "m1" } }] : []),
      usageSummary: async () => [{ key: "chat.main", calls: 4, costMicroUsd: 900 }],
      health: async () => ({ models: [{ modelId: "m1", calls: 4, errorRate: 0.02, p95LatencyMs: 300 }] }),
      promoteRoute: async (actor: string, t: string, v: number) => { calls.push(`promote:${actor}:${t}:${v}`); },
    };
    await configureAdmin({ db: null, apis: { ai: { admin: ai }, accounts: accounts() } });
    const c = aiConsole(rt);
    expect(c.source).toBe("real");
    expect((await c.models())[0]).toMatchObject({ id: "m1", tools: true });
    expect((await c.routes()).map((x) => x.id)).toEqual(["chat.main@3"]);
    expect((await c.drafts()).map((x) => x.id)).toEqual(["chat.main@4"]);
    expect(await c.totalSpend()).toBe(900);
    expect((await c.health())[0]).toMatchObject({ errorRatePct: 2, p95Ms: 300 });
    await c.promoteRoute({ actor: { userId: "own_1" } } as never, "chat.main@4");
    expect(calls).toContain("promote:own_1:chat.main:4");
  });
});
