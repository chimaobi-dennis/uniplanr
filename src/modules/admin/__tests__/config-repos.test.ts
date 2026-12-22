import { PGlite } from "@electric-sql/pglite";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { configureAdmin } from "../configure";
import { createAiConfigRepo, createProviderConfigRepo, createSecretBox } from "../config-repos";
import { aiConsole, billingReads } from "../facades";
import { authorize } from "../guard";
import { createAdminRuntime, getAdminRuntime, resetAdminRuntime } from "../runtime";
import { SQL_DDL_EXTRA, type SqlTx } from "../sql-audit";

/** PGlite stands in for Prisma's raw API. Trimmed copies of the schema-v2 tables (only what the repos touch). Never a real database. */
const DDL = `
CREATE TYPE payment_provider_key AS ENUM ('stripe','paystack','flutterwave','remita');
CREATE TYPE provider_mode AS ENUM ('test','live');
CREATE TYPE ai_model_status AS ENUM ('enabled','disabled');
CREATE TYPE route_version_status AS ENUM ('draft','testing','active','superseded');
CREATE TABLE payment_provider_config (id UUID PRIMARY KEY, provider payment_provider_key NOT NULL, mode provider_mode NOT NULL DEFAULT 'test', enabled BOOLEAN NOT NULL DEFAULT false, priority INT NOT NULL DEFAULT 100, routing JSONB,
  currencies TEXT[] NOT NULL DEFAULT '{}', countries TEXT[] NOT NULL DEFAULT '{}', methods TEXT[] NOT NULL DEFAULT '{}', credentials_ciphertext BYTEA, key_id TEXT, credentials_updated_at TIMESTAMPTZ, credentials_updated_by UUID,
  last_tested_at TIMESTAMPTZ, last_test_ok BOOLEAN, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (provider, mode));
CREATE TABLE ai_provider (id UUID PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true, credential_env_var TEXT, credential_ciphertext BYTEA, last_tested_at TIMESTAMPTZ, last_test_ok BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE ai_model (id UUID PRIMARY KEY, provider_id UUID NOT NULL REFERENCES ai_provider(id), model_id TEXT NOT NULL, display_name TEXT NOT NULL, status ai_model_status NOT NULL DEFAULT 'enabled',
  input_price_micros BIGINT NOT NULL, output_price_micros BIGINT NOT NULL, capabilities JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (provider_id, model_id));
CREATE TABLE ai_route (id UUID PRIMARY KEY, task_key TEXT UNIQUE NOT NULL, active_version_id UUID, kill_switch BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE ai_route_version (id UUID PRIMARY KEY, route_id UUID NOT NULL REFERENCES ai_route(id) ON DELETE CASCADE, version INT NOT NULL, status route_version_status NOT NULL DEFAULT 'draft', primary_model_id UUID NOT NULL REFERENCES ai_model(id),
  fallback_model_ids UUID[] NOT NULL DEFAULT '{}', plan_overrides JSONB, canary_percent INT, note TEXT, created_by UUID, activated_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (route_id, version));
CREATE TABLE ai_test_report (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), model_id UUID NOT NULL REFERENCES ai_model(id) ON DELETE CASCADE, task_key TEXT NOT NULL, cases INT NOT NULL, passed INT NOT NULL, pass_rate NUMERIC(5,4) NOT NULL, cost_micros BIGINT NOT NULL DEFAULT 0, p50_ms INT, p95_ms INT, baseline JSONB, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE ai_settings (id TEXT PRIMARY KEY DEFAULT 'global', global_kill_switch BOOLEAN NOT NULL DEFAULT false, daily_cost_ceiling_micros BIGINT, updated_by UUID, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE ai_usage (id BIGSERIAL PRIMARY KEY, task_key TEXT NOT NULL, model_id UUID, plan_key TEXT, cost_micros BIGINT NOT NULL DEFAULT 0, latency_ms INT, status TEXT NOT NULL DEFAULT 'ok', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE audit_log (id BIGSERIAL PRIMARY KEY, actor_id UUID, actor_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, before JSONB, after JSONB, reason TEXT, ip_hash TEXT, user_agent TEXT, impersonator_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE advisor_assignment (id SERIAL PRIMARY KEY, advisor_id UUID, student_id UUID, status TEXT, ended_at TIMESTAMPTZ);
CREATE TABLE role (id UUID PRIMARY KEY, key TEXT); CREATE TABLE user_role (user_id UUID, role_id UUID);`;

function prismaLike(pg: PGlite): SqlTx {
  const mk = (c: Pick<PGlite, "query">) => ({
    $queryRawUnsafe: async (sql: string, ...v: unknown[]) => (await c.query(sql, v)).rows as never,
    $executeRawUnsafe: async (sql: string, ...v: unknown[]) => (await c.query(sql, v)).affectedRows ?? 0,
  });
  return { ...mk(pg), $transaction: (fn) => pg.transaction((tx) => fn(mk(tx))) };
}
const KEY = randomBytes(32).toString("base64");
const OWNER = { id: "s1", userId: "own_1", anonymousId: null, roles: ["owner"], twoFactorVerified: true, expiresAt: "2099-01-01T00:00:00Z" };
const ACTOR = "11111111-1111-4111-8111-111111111111";

let pg: PGlite; let db: SqlTx;
beforeEach(async () => { pg = new PGlite(); await pg.exec(DDL); await pg.exec(SQL_DDL_EXTRA); db = prismaLike(pg); });

describe("secret box", () => {
  it("round-trips and rejects tampering and a wrong-size key", () => {
    const box = createSecretBox(KEY)!;
    const blob = box.seal({ secretKey: "sk_test_123456" });
    expect(box.open(blob)).toEqual({ secretKey: "sk_test_123456" });
    expect(Buffer.from(blob).toString("utf8")).not.toContain("sk_test");
    blob[blob.length - 1] ^= 1;
    expect(() => box.open(blob)).toThrow();
    expect(() => createSecretBox(Buffer.alloc(16).toString("base64"))).toThrow();
    expect(createSecretBox(undefined)).toBeUndefined();
  });
});

describe("payment provider repo", () => {
  it("stores credentials encrypted and write-only; settings persist", async () => {
    const repo = createProviderConfigRepo(db, createSecretBox(KEY));
    await repo.saveSettings({ provider: "paystack", mode: "test", enabled: true, priority: 1, countries: ["NG"], currencies: ["NGN"] });
    await repo.setKey({ provider: "paystack", mode: "test", name: "secretKey", value: "sk_test_abcdef1234", actor: ACTOR });
    await repo.setKey({ provider: "paystack", mode: "test", name: "publicKey", value: "pk_test_zzzz9876", actor: "dev_user" });
    const [p] = await repo.list();
    expect(p).toMatchObject({ provider: "paystack", mode: "test", enabled: true, priority: 1, countries: ["NG"] });
    expect(p!.keys).toEqual(expect.arrayContaining([{ name: "secretKey", set: true, last4: "1234" }, { name: "publicKey", set: true, last4: "9876" }]));
    expect(JSON.stringify(p)).not.toContain("sk_test_abcdef");
    const raw = await pg.query<{ credentials_ciphertext: Uint8Array; key_id: string }>("SELECT credentials_ciphertext, key_id FROM payment_provider_config");
    expect(Buffer.from(raw.rows[0]!.credentials_ciphertext).toString("latin1")).not.toContain("sk_test");
    expect(raw.rows[0]!.key_id).toBe("master-1");
    await repo.recordTest("paystack", "test", true);
    expect((await repo.list())[0]!.lastTestOk).toBe(true);
  });
  it("fails closed without a master key", async () => {
    await expect(createProviderConfigRepo(db, undefined).setKey({ provider: "stripe", mode: "test", name: "secretKey", value: "sk_test_xx123456", actor: ACTOR })).rejects.toThrow(/not configured/);
  });
});

describe("AI config repo", () => {
  it("registers models, drafts and promotes versions atomically, rolls back, kill switch, spend", async () => {
    const repo = createAiConfigRepo(db);
    await repo.upsertProvider({ key: "anthropic", name: "Anthropic", credentialEnvVar: "ANTHROPIC_API_KEY" });
    const a = await repo.addModel({ providerKey: "anthropic", providerModelId: "vendor-model-a", displayName: "A", inMicro: 3_000_000, outMicro: 15_000_000, tools: true });
    const b = await repo.addModel({ providerKey: "anthropic", providerModelId: "vendor-model-b", displayName: "B", inMicro: 1_000_000, outMicro: 5_000_000 });
    expect((await repo.models()).every((m) => !m.enabled)).toBe(true);
    await repo.setModelEnabled(a, true);
    expect((await repo.providers())[0]).toMatchObject({ keySource: "env" });

    expect(await repo.draftRoute(ACTOR, { task: "chat.main", primaryModelId: a, fallbackModelIds: [b] })).toBe(1);
    expect(await repo.draftRoute(ACTOR, { task: "chat.main", primaryModelId: b, fallbackModelIds: [], canaryPercent: 10 })).toBe(2);
    await repo.promote("chat.main", 1);
    await repo.promote("chat.main", 2);
    const vs = await repo.routeVersions("chat.main");
    expect(vs.map((v) => [v.version, v.status, v.active])).toEqual([[2, "active", true], [1, "superseded", false]]);
    expect(await repo.rollback("chat.main")).toBe(1);
    expect((await repo.routeVersions("chat.main")).find((v) => v.active)!.version).toBe(1);
    await expect(repo.rollback("chat.main")).rejects.toMatchObject({ code: "conflict" });
    await expect(repo.promote("chat.main", 9)).rejects.toMatchObject({ code: "not_found" });

    await repo.setGlobalKillSwitch(true, "dev_user");
    expect((await repo.settings()).globalKillSwitch).toBe(true);
    await pg.query("INSERT INTO ai_usage (task_key, model_id, plan_key, cost_micros, latency_ms, status) VALUES ('chat.main', $1, 'pro', 500, 120, 'ok'), ('chat.main', $1, 'pro', 700, 480, 'error')", [a]);
    expect(await repo.spend("task")).toEqual([{ key: "chat.main", calls: 2, costMicroUsd: 1200 }]);
    expect((await repo.health())[0]).toMatchObject({ calls: 2, errorRatePct: 50 });
  });
});

describe("configureAdmin with a database: console write path", () => {
  it("saves AI and provider settings through the services and survives a restart", async () => {
    resetAdminRuntime(createAdminRuntime({ users: 10, getSession: async () => OWNER as never }));
    const r = await configureAdmin({ db, apis: {}, secretKey: KEY });
    expect(r).toMatchObject({ settings: "sql", credentials: "encrypted" });
    const rt = getAdminRuntime();
    const ctx = await authorize("billing.providers.edit", undefined, { reason: "initial setup" });
    await rt.billing.setProviderKey(ctx, { provider: "stripe", name: "secretKey", value: "sk_test_longenough1", reason: "initial setup" });
    await rt.billing.setProviderKey(ctx, { provider: "stripe", name: "publicKey", value: "pk_test_longenough2", reason: "initial setup" });
    await rt.billing.configureProvider(ctx, { provider: "stripe", enabled: true, priority: 2, reason: "go" });
    const ai = aiConsole(rt);
    await ai.addModel!(ctx, { providerKey: "anthropic", providerModelId: "m-x", displayName: "X", inMicro: 1, outMicro: 2 }).catch((e) => expect(String(e)).toMatch(/provider/i));
    await createAiConfigRepo(db).upsertProvider({ key: "anthropic", name: "Anthropic" });
    await ai.addModel!(ctx, { providerKey: "anthropic", providerModelId: "m-x", displayName: "X", inMicro: 1, outMicro: 2 });
    const [m] = await ai.models();
    await ai.setModelStatus(ctx, { modelId: m!.id, status: "active" });
    await ai.draftRoute(ctx, { task: "chat.main", primaryModelId: m!.id, fallbackModelIds: [] });
    // Test before activate: a new primary with no golden run, or a failing one, cannot go live without an explicit, reasoned override.
    await expect(ai.promoteRoute(ctx, "chat.main@1")).rejects.toThrow(/not passed a golden test/);
    await db.$executeRawUnsafe("INSERT INTO ai_test_report (id, model_id, task_key, cases, passed, pass_rate, cost_micros, at) VALUES (gen_random_uuid(), $1::uuid, 'chat.main', 10, 5, 0.5, 0, now())", m!.id);
    await expect(ai.promoteRoute(ctx, "chat.main@1")).rejects.toThrow(/scored 50%/);
    await expect(ai.promoteRoute(ctx, "chat.main@1", { force: true })).rejects.toThrow(/reason is required/i);
    await db.$executeRawUnsafe("INSERT INTO ai_test_report (id, model_id, task_key, cases, passed, pass_rate, cost_micros, at) VALUES (gen_random_uuid(), $1::uuid, 'chat.main', 10, 9, 0.9, 0, now() + interval '1 second')", m!.id);
    await ai.promoteRoute(ctx, "chat.main@1");
    // a draft that keeps the live primary needs no new test
    await ai.draftRoute(ctx, { task: "chat.main", primaryModelId: m!.id, fallbackModelIds: [] });
    await ai.promoteRoute(ctx, "chat.main@2");
    // "restart": a fresh runtime reads the same database
    resetAdminRuntime(createAdminRuntime({ users: 10, getSession: async () => OWNER as never }));
    await configureAdmin({ db, apis: {}, secretKey: KEY });
    const rt2 = getAdminRuntime();
    const stripe = (await billingReads(rt2).providers()).find((p) => p.key === "stripe")!;
    expect(stripe).toMatchObject({ enabled: true, priority: 2 });
    expect(stripe.keys.map((k) => [k.name, k.set])).toEqual([["publicKey", true], ["secretKey", true]]);
    expect(JSON.stringify(stripe)).not.toContain("sk_test_longenough1");
    const ai2 = aiConsole(rt2);
    expect((await ai2.models())[0]).toMatchObject({ status: "active" });
    expect((await ai2.routes()).map((x) => x.id)).toEqual(["chat.main@2"]);
    const audit = await rt2.audit.list({});
    expect(JSON.stringify(audit)).not.toContain("sk_test_longenough");
    expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(["billing.provider.key.set", "ai.route.promote", "ai.model.add"]));
    expect(await rt2.audit.verify()).toBe(true);
  });
});
