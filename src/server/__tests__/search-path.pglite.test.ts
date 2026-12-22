import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { withSearchPath } from "../db";
// eslint-disable-next-line no-restricted-imports -- test-only: the audit store that the admin pages write through
import { createSqlAuditStore } from "@/modules/admin/sql-audit";

let pg: Awaited<ReturnType<typeof startTestDb>>;
beforeAll(async () => { pg = await startTestDb(); }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("raw SQL with unqualified table names", () => {
  it("works through withSearchPath, and fails on a bare client whose search_path is public", async () => {
    await pg.pg.exec("SET search_path = public"); // what a pooler connection looks like
    const raw = pg.client as unknown as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<unknown[]> };
    const wrapped = withSearchPath(pg.client as never, "uniplanr") as unknown as typeof raw & { $transaction(fn: (tx: typeof raw) => Promise<unknown>): Promise<unknown> };
    expect(await wrapped.$queryRawUnsafe("select count(*)::int as n from ai_provider")).toEqual([{ n: 0 }]);
    // Interactive transactions (the audit chain's append) and batched ones too: the admin audit and payment-provider pages failed on exactly this.
    await expect(wrapped.$transaction(async (tx: typeof raw) => tx.$queryRawUnsafe("select count(*)::int as n from ai_provider"))).resolves.toEqual([{ n: 0 }]);
    const audit = createSqlAuditStore(wrapped as never);
    const rec = await audit.append(async (prev) => ({ id: "", actorId: "owner", action: "test.read", target: { type: "page", id: "audit" }, at: new Date().toISOString(), prevHash: prev, hash: "h1", kind: "read" as never }));
    expect(rec.id).toBeTruthy();
    expect((await audit.query({ limit: 5 })).length).toBe(1);
    // Last: a failing statement closes the single PGlite connection. The setting was transaction-local, so a bare call is back to public.
    await expect(raw.$queryRawUnsafe("select 1 from ai_provider")).rejects.toThrow();
  });
});
