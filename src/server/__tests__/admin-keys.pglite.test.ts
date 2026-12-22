import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { resetSingletons } from "@/modules/_shared/singleton";
import { aiConsole, getAdminRuntime } from "@/modules/admin";
import { getAiAdmin } from "@/modules/ai";
import { getBillingRuntime } from "@/modules/billing";
import { MODULE_NAMES } from "../config";
import { createContainer } from "../container";
import { withSearchPath, type Db } from "../db";

/**
 * Keys the owner pastes in the admin console after deploy (decision D8), end to end on a real Postgres engine (PGlite, real migrations):
 * AI provider keys are stored encrypted under CRYPTO_MASTER_KEY alone, resolved at call time (env wins), tested through the real
 * adapter with a fake `fetch`; payment keys saved by admin are read by billing from the same bytes. Synthetic keys only.
 */
const allReal = Object.fromEntries(MODULE_NAMES.map((n) => [`MODULE_${n.toUpperCase()}`, "real"]));
const env: Record<string, string> = { NODE_ENV: "test", APP_ENV: "staging", ...allReal, CRYPTO_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") };
let pg: Awaited<ReturnType<typeof startTestDb>>;
const dbOf = (): Db => ({ mode: "prisma", schema: "uniplanr", client: async () => pg.client, ping: async () => ({ reachable: true, schemaPresent: true, latencyMs: 0 }), close: async () => undefined });
const ACTOR = "00000000-0000-4000-8000-0000000000a1";
const ctx = { actor: { userId: ACTOR, roles: ["owner"] }, at: new Date().toISOString(), write: async () => undefined } as never;
const PASTED = "sk-ant-pasted-synthetic-1234";
const raw = (p: { client: unknown }) => p.client as unknown as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<Record<string, unknown>[]> };

beforeAll(async () => { pg = await startTestDb(); }, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await pg?.stop(); });

describe("owner-entered keys", () => {
  it("AI: paste, mask, test through the real adapter, env wins, remove", async () => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENROUTER_API_KEY", ""); vi.stubEnv("UNIPLANR_MASTER_KEYS", "");
    resetSingletons();
    const c = await createContainer({ env, db: dbOf(), skipGuard: true });
    const console_ = aiConsole(getAdminRuntime());
    const anthropic = () => console_.providers().then((ps) => ps.find((p) => p.key === "anthropic")!);

    expect((await anthropic()).keyStatus).toBe("missing");
    await console_.setProviderKey!(ctx, { providerId: (await anthropic()).id, key: PASTED });
    const after = await anthropic();
    expect(after).toMatchObject({ keyStatus: "set", last4: "1234" });
    expect(JSON.stringify(after)).not.toContain(PASTED);
    const stored = await raw(pg).$queryRawUnsafe("SELECT credential_ciphertext FROM ai_provider WHERE key = 'anthropic'");
    expect(Buffer.from(stored[0]!.credential_ciphertext as Uint8Array).toString("utf8")).not.toContain("pasted-synthetic");

    // Test connection: real adapter, fake provider endpoint; the pasted key must be what is sent.
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init?: { headers?: Record<string, string> }) => {
      seen.push(String(new Headers(init?.headers).get("x-api-key")));
      return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "pong" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
    });
    await expect(console_.testProvider(ctx, (await anthropic()).id)).resolves.toEqual({ ok: true });
    expect(seen).toContain(PASTED);
    expect((await anthropic()).lastTestOk).toBe(true);

    // Env wins, resolved at call time (no restart); the pasted key stays stored underneath.
    vi.stubEnv("ANTHROPIC_API_KEY", "env-key-synthetic-9999");
    expect(await anthropic()).toMatchObject({ keyStatus: "env", last4: "9999" });
    seen.length = 0;
    await console_.testProvider(ctx, (await anthropic()).id);
    expect(seen).toContain("env-key-synthetic-9999");
    vi.stubEnv("ANTHROPIC_API_KEY", "");

    // A rejected key is reported with a reason, not swallowed.
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), { status: 401, headers: { "content-type": "application/json" } }));
    await expect(console_.testProvider(ctx, (await anthropic()).id)).rejects.toThrow(/Connection test failed/);
    expect((await anthropic()).lastTestOk).toBe(false);

    await console_.clearProviderKey!(ctx, (await anthropic()).id);
    expect((await anthropic()).keyStatus).toBe("missing");
    expect(getAiAdmin()).toBeTruthy();
    await c.dispose();
  }, 90_000);

  it("payments: a key saved in admin is honoured by billing; env wins", async () => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    resetSingletons();
    const c = await createContainer({ env, db: dbOf(), skipGuard: true });
    const repos = getAdminRuntime().ext.repos!;
    await repos.providers.setKey({ provider: "paystack", mode: "test", name: "secretKey", value: "sk_test_synthetic_5678", actor: ACTOR });
    await repos.providers.setKey({ provider: "paystack", mode: "test", name: "publicKey", value: "pk_test_synthetic_4321", actor: ACTOR });

    const billing = getBillingRuntime().providers;
    const creds = await billing.getProviderConfig("paystack", "test");
    expect(creds).toMatchObject({ mode: "test", secretKey: "sk_test_synthetic_5678", publicKey: "pk_test_synthetic_4321" });
    // Admin's masked view reads the same bytes back.
    const row = (await repos.providers.list()).find((r) => r.provider === "paystack" && r.mode === "test")!;
    expect(row.keys).toEqual(expect.arrayContaining([{ name: "secretKey", set: true, last4: "5678" }]));
    expect(JSON.stringify(row)).not.toContain("sk_test_synthetic");

    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_from_env_0000");
    expect((await getBillingRuntime().providers.getProviderConfig("paystack", "test"))?.secretKey).toBe("sk_test_from_env_0000");
    await c.dispose();
  }, 90_000);

  // Last: it leaves the connection on the pooler's search_path.
  it("on the pooler's public search_path: save an AI key and a payment key, with the audit chain written in a transaction", async () => {
    await pg.pg.exec("SET search_path = public"); // what a transaction-mode pooler connection looks like
    const pooled = withSearchPath(pg.client as never, "uniplanr") as unknown as typeof pg.client;
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENROUTER_API_KEY", ""); vi.stubEnv("UNIPLANR_MASTER_KEYS", ""); vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    resetSingletons();
    const c = await createContainer({ env, db: { ...dbOf(), client: async () => pooled }, skipGuard: true });
    const rt = getAdminRuntime();
    const console_ = aiConsole(rt);
    const anthropic = (await console_.providers()).find((p) => p.key === "anthropic")!;
    await console_.setProviderKey!(ctx, { providerId: anthropic.id, key: "sk-test-not-real" });
    expect((await console_.providers()).find((p) => p.key === "anthropic")).toMatchObject({ keyStatus: "set", last4: "real" });
    await rt.ext.repos!.providers.setKey({ provider: "paystack", mode: "test", name: "secretKey", value: "sk_test_synthetic_5678", actor: ACTOR });
    // The audit chain appends inside an interactive transaction: the path the owner's key save took.
    await rt.audit.record({ actorId: ACTOR, action: "ai.provider.key_set", target: { type: "ai_provider", id: anthropic.id }, reason: "regression: pooler search_path" });
    expect((await rt.audit.list({ action: "ai.provider.key_set" })).length).toBe(1);
    expect(await rt.audit.verify()).toBe(true);
    await c.dispose();
  }, 90_000);

  it("AI: register a model by provider key (select value), then list it", async () => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    resetSingletons();
    await pg.pg.exec("SET search_path = public"); // pooler-like
    const pooled = withSearchPath(pg.client as never, "uniplanr") as unknown as typeof pg.client;
    await createContainer({ env, db: { ...dbOf(), client: async () => pooled }, skipGuard: true });
    const console_ = aiConsole(getAdminRuntime());
    expect(console_.addModel).toBeTypeOf("function");
    const providers = await console_.providers();
    expect(providers.map((p) => p.key)).toContain("openrouter");
    await console_.addModel!(ctx, { providerKey: "openrouter", providerModelId: "openai/gpt-6-luna", displayName: "OpenAI: GPT-6 Luna", inMicro: 100_000, outMicro: 500_000 });
    const m = (await console_.models()).find((x) => x.providerModelId === "openai/gpt-6-luna");
    expect(m).toMatchObject({ displayName: "OpenAI: GPT-6 Luna", inPerMTokMicroUsd: 100_000, outPerMTokMicroUsd: 500_000 });
    // By provider id as well, and registering the same model again updates it instead of failing.
    const openrouter = providers.find((p) => p.key === "openrouter")!;
    await console_.addModel!(ctx, { providerKey: openrouter.id, providerModelId: "openai/gpt-6-luna", displayName: "OpenAI: GPT-6 Luna v2", inMicro: 150_000, outMicro: 600_000 });
    expect((await console_.models()).filter((x) => x.providerModelId === "openai/gpt-6-luna")).toHaveLength(1);
    await expect(console_.addModel!(ctx, { providerKey: "no-such-provider", providerModelId: "x", displayName: "x", inMicro: 1, outMicro: 1 })).rejects.toThrow(/Unknown provider/);
  });
});
