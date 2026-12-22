import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { keyringFromEnv } from "@/lib/crypto";
import { createAiConfigRepo } from "@/modules/admin";
import {
  SqlAiRegistry, configureAi, createAdapterResolver, createAiAdmin, createGateway, jsonlGoldenSource, seedRegistry, sqlFromPrisma,
} from "@/modules/ai";

/**
 * Vercel runs many instances, and Next can hold more than one copy of a module inside one instance. A key pasted through one must be
 * usable by every other: credentials are read from the database at call time, never from memory another request wrote.
 */
const KEY = "sk-test-not-real";
let pg: Awaited<ReturnType<typeof startTestDb>>;
const ring = () => keyringFromEnv();
const pong = () => new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "pong" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });

function instance() {
  const repo = new SqlAiRegistry(sqlFromPrisma(pg.client as never));
  const resolveAdapter = createAdapterResolver({ repo, keyring: () => { try { return ring(); } catch { return null; } } });
  const gateway = createGateway({ repo, resolveAdapter });
  const admin = createAiAdmin({ gateway, golden: jsonlGoldenSource("evals/ai/dataset.jsonl"), resolveAdapter, keyring: () => ring() });
  return { repo, resolveAdapter, gateway, admin };
}

beforeAll(async () => {
  vi.stubEnv("CRYPTO_MASTER_KEY", Buffer.alloc(32, 9).toString("base64"));
  vi.stubEnv("UNIPLANR_MASTER_KEYS", ""); vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENROUTER_API_KEY", "");
  pg = await startTestDb();
  await seedRegistry(new SqlAiRegistry(sqlFromPrisma(pg.client as never)));
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await pg?.stop(); });

describe("provider keys across instances", () => {
  it("saved in instance A, tested and called in instance B (separate runtimes, one database)", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: { headers?: Record<string, string> }) => { seen.push(String(new Headers(init?.headers).get("x-api-key"))); return pong(); });
    const A = instance(), B = instance();
    // B looked before A saved: nothing there, and B must not remember that.
    expect((await B.admin.testProvider("owner", "anthropic")).keyConfigured).toBe(false);
    await A.admin.setProviderKey("owner", "anthropic", KEY);
    expect(await B.admin.keyHint("anthropic")).toEqual({ source: "stored", last4: "real" });
    await expect(B.admin.testProvider("owner", "anthropic")).resolves.toMatchObject({ keyConfigured: true, ok: true });
    // The gateway's own adapter in B (what a real task call uses) is built from the same stored key.
    const provider = (await B.repo.getProvider("anthropic"))!;
    const adapter = await B.resolveAdapter(provider);
    expect(adapter).not.toBeNull();
    expect(seen).toContain(KEY);
    // Replaced in A: B sees the new key on its next call (adapters are keyed by the key's fingerprint, not remembered by id).
    await A.admin.setProviderKey("owner", "anthropic", "sk-test-not-real-2");
    seen.length = 0;
    await B.admin.testProvider("owner", "anthropic");
    expect(seen).toContain("sk-test-not-real-2");
    // Removed in A: B stops using it.
    await A.admin.clearProviderKey("owner", "anthropic");
    expect((await B.admin.testProvider("owner", "anthropic")).keyConfigured).toBe(false);
  }, 60_000);

  it("a second copy of the ai module in the same process (the admin bundle) still sees stored keys", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (_u: unknown, init?: { headers?: Record<string, string> }) => { seen.push(String(new Headers(init?.headers).get("x-api-key"))); return pong(); });
    await configureAi({ db: pg.client, apis: {}, now: () => new Date() });
    const first = (await import("@/modules/ai")).getAiAdmin();
    await first.setProviderKey("owner", "anthropic", KEY);
    vi.resetModules(); // a fresh copy of every module, as a second bundle would have; process-wide state survives
    const copy = (await import("@/modules/ai")).getAiAdmin();
    await expect(copy.testProvider("owner", "anthropic")).resolves.toMatchObject({ keyConfigured: true, ok: true });
    expect(seen).toContain(KEY);
  }, 60_000);
});

describe("golden runs are visible to the admin activation guard", () => {
  it("a report saved by the AI module is the pass rate the console checks before a route goes live", async () => {
    const { repo } = instance();
    const model = (await repo.listModels())[0]!;
    const admin = createAiConfigRepo(pg.client as never);
    expect(await admin.latestPassRate(model.id, "classify")).toBeNull();
    await repo.saveTestReport({ modelId: model.id, taskKey: "classify", at: new Date(Date.now() - 1000).toISOString(), cases: 3, passed: 1, passRate: 1 / 3, costMicroUsd: 0, p50LatencyMs: 1, p95LatencyMs: 2 } as never);
    await repo.saveTestReport({ modelId: model.id, taskKey: "classify", at: new Date().toISOString(), cases: 3, passed: 3, passRate: 1, costMicroUsd: 0, p50LatencyMs: 1, p95LatencyMs: 2 } as never);
    expect(await admin.latestPassRate(model.id, "classify")).toBe(1); // newest wins
    expect(await admin.latestPassRate(model.id, "chat.main")).toBeNull();
  });
});
