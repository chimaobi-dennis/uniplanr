import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { withSearchPath } from "../db";

let pg: Awaited<ReturnType<typeof startTestDb>>;
beforeAll(async () => { pg = await startTestDb(); }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("raw SQL with unqualified table names", () => {
  it("works through withSearchPath, and fails on a bare client whose search_path is public", async () => {
    await pg.pg.exec("SET search_path = public"); // what a pooler connection looks like
    const raw = pg.client as unknown as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<unknown[]> };
    const wrapped = withSearchPath(pg.client as never, "uniplanr") as unknown as typeof raw;
    expect(await wrapped.$queryRawUnsafe("select count(*)::int as n from ai_provider")).toEqual([{ n: 0 }]);
    // Last: a failing statement closes the single PGlite connection. The setting was transaction-local, so a bare call is back to public.
    await expect(raw.$queryRawUnsafe("select 1 from ai_provider")).rejects.toThrow();
  });
});
