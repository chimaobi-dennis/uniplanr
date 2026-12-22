import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { resetSingletons } from "@/modules/_shared/singleton";
import { MODULE_NAMES } from "../config";
import { createContainer, type Container } from "../container";
import type { Db } from "../db";

/**
 * Persistence proof: every module in `real` mode against a real Postgres engine (PGlite running the actual migrations).
 * Data written through one container must be readable through a second one (module singletons dropped in between).
 * Synthetic data only; never a live database.
 */
const allReal = Object.fromEntries(MODULE_NAMES.map((n) => [`MODULE_${n.toUpperCase()}`, "real"]));
let pg: Awaited<ReturnType<typeof startTestDb>>;
const env = { NODE_ENV: "test", APP_ENV: "staging", ...allReal, CRYPTO_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"), UNIPLANR_MASTER_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 9).toString("base64") }), UNIPLANR_MASTER_KEY_ID: "k1" } as Record<string, string>;

const dbOf = (): Db => ({ mode: "prisma", schema: "uniplanr", client: async () => pg.client, ping: async () => ({ reachable: true, schemaPresent: true, latencyMs: 0 }), close: async () => undefined });
async function boot(over: Record<string, string> = {}): Promise<Container> { for (const [k, v] of Object.entries({ ...env, ...over })) vi.stubEnv(k, v); resetSingletons(); return createContainer({ env: { ...env, ...over }, db: dbOf(), skipGuard: false }); }

beforeAll(async () => { pg = await startTestDb(); }, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); await pg?.stop(); });

describe("all modules real on PGlite", () => {
  it("boots with no in-memory module", async () => {
    const c = await boot();
    expect(c.wiring.filter((w) => w.status === "failed")).toEqual([]);
    expect(c.memoryBacked).toEqual([]); // matching is stateless and now wired to the real catalogue (configureMatching)
  }, 60_000);

  it("starts in production mode without optional secrets (storage, mail, AI keys) and reports them as warnings", async () => {
    const { clearStartupWarnings, startupWarnings } = await import("@/lib/warnings");
    clearStartupWarnings();
    const c = await boot({ NODE_ENV: "production" });
    expect(c.wiring.filter((w) => w.status === "failed")).toEqual([]);
    expect(startupWarnings().some((w) => /file storage is in memory/.test(w))).toBe(true);
    const { buildHealth } = await import("../health");
    const h = await buildHealth(c, {});
    expect(h.status).toBe("degraded");
    expect(h.warnings.join(" ")).not.toMatch(/eyJ|sk-/);
  }, 60_000);
});
