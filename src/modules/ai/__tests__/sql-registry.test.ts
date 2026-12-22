import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { testKeyring } from "@/lib/crypto";
import { createAiAdmin } from "../admin";
import { createAdapterResolver } from "../credentials";
import { FakeProvider } from "../adapters/fake";
import { createGateway } from "../gateway";
import { SqlAiRegistry, idFor } from "../registry/sql";
import { sqlFromPglite } from "../registry/sql-port";
import { seedRegistry } from "../seed";
import { validateRouteConfig } from "../registry/validate";
import { z } from "zod";

const MIG = "prisma/migrations";
const read = (f: string) => readFileSync(`${MIG}/${f}`, "utf8");

/** Applies only the AI tables from WS-A's real migration SQL (types, tables, FKs, partial unique index, checks). */
async function freshDb() {
  const pg = new PGlite();
  const init = read("20261222000000_init/migration.sql");
  const blocks = init.split(/;\s*\n/).map((b) => `${b};`);
  const keep = blocks.filter((b) =>
    /CREATE TYPE "(ai_model_status|route_version_status)"/.test(b) ||
    /CREATE TABLE "(ai_[a-z_]+|audit_log)"/.test(b) ||
    /CREATE (UNIQUE )?INDEX "ai_[a-z_]+"/.test(b) ||
    (/ADD CONSTRAINT/.test(b) && /REFERENCES "ai_/.test(b) && /ALTER TABLE "ai_/.test(b)));
  const cons = read("20261222000100_constraints/migration.sql").split("\n").filter((l) => /"ai_(route_version|provider)/.test(l) && /^(ALTER|CREATE UNIQUE)/.test(l));
  await pg.exec("CREATE SCHEMA uniplanr; SET search_path TO uniplanr;");
  for (const b of [...keep, ...cons]) { const sql = b.replace(/^--.*$/gm, "").trim(); if (sql) { try { await pg.exec(sql); } catch (e) { throw new Error(`${String(e)} :: ${sql.slice(0, 200)}`); } } }
  return pg;
}

const OK = '{"label":"deadline_question"}';
const ring = testKeyring();

describe("SqlAiRegistry on PGlite (WS-A tables)", () => {
  let repo: SqlAiRegistry;
  beforeAll(async () => {
    const pg = await freshDb();
    const port = sqlFromPglite(pg);
    repo = new SqlAiRegistry({ async query(q, p) { try { return await port.query(q, p); } catch (e) { throw new Error(`${String(e)} :: ${q.slice(0, 160)}`); } } });
    await seedRegistry(repo);
  });

  it("seeds providers, models and active routes that satisfy capabilities", async () => {
    const models = await repo.listModels();
    expect(models.map((m) => m.providerModelId)).toContain("claude-sonnet-5-5");
    expect(models.every((m) => m.status === "active")).toBe(true);
    const routes = await repo.listActiveRoutes();
    expect(routes.length).toBeGreaterThan(15);
    for (const r of routes) expect(validateRouteConfig(r.taskKey, r.config, models), r.taskKey).toEqual([]);
    expect((await repo.getActiveRoute("chat.main"))!.config.planOverrides.premium?.primary).toBe(idFor("claude-opus"));
  });

  it("keeps draft/deprecated status although the column only has enabled|disabled", async () => {
    const m = (await repo.getModel("claude-haiku"))!;
    await repo.upsertModel({ ...m, status: "deprecated" });
    expect((await repo.getModel("claude-haiku"))!.status).toBe("deprecated");
    await repo.upsertModel({ ...m, status: "draft" });
    expect((await repo.getModel("claude-haiku"))!.status).toBe("draft");
    await repo.upsertModel({ ...m, status: "active" });
  });

  it("versions routes, activates one at a time, and rolls back", async () => {
    const base = (await repo.getActiveRoute("classify"))!;
    const v2 = await repo.addRouteVersion({ taskKey: "classify", createdBy: "admin-label", note: "n", status: "draft", config: { ...base.config, params: { maxOutputTokens: 100 }, canary: { modelId: "claude-opus", percent: 10 } } });
    expect(v2.version).toBe(base.version + 1);
    expect(v2.createdBy).toBe("admin-label");
    expect(v2.config.canary).toEqual({ modelId: idFor("claude-opus"), percent: 10 });
    await repo.activateRouteVersion("classify", v2.version);
    expect((await repo.getActiveRoute("classify"))!.version).toBe(v2.version);
    await repo.activateRouteVersion("classify", base.version);
    const versions = await repo.listRouteVersions("classify");
    expect(versions.filter((v) => v.status === "active")).toHaveLength(1);
  });

  it("round-trips usage, test reports, settings, samples (with purge) and audit", async () => {
    await repo.appendUsage({ id: "x", at: new Date().toISOString(), taskKey: "classify", modelId: "claude-haiku", providerId: "anthropic", userId: null, plan: "free", inputTokens: 10, outputTokens: 5, costMicroUsd: 42, latencyMs: 12, success: false, fallbackUsed: true, attempts: 2, errorClass: "overloaded", routeVersion: 1, promptVersion: "p@1" });
    const [u] = await repo.queryUsage({ taskKey: "classify" });
    expect(u).toMatchObject({ costMicroUsd: 42, success: false, fallbackUsed: true, attempts: 2, errorClass: "overloaded", providerId: "anthropic", modelId: idFor("claude-haiku"), routeVersion: 1 });

    await repo.saveTestReport({ modelId: "claude-haiku", taskKey: "classify", at: new Date().toISOString(), cases: 3, passed: 3, passRate: 1, costMicroUsd: 9, p50LatencyMs: 5, p95LatencyMs: 9 });
    expect((await repo.latestTestReport("claude-haiku", "classify"))!.passRate).toBe(1);

    await repo.saveSettings({ globalKillSwitch: true, dailyCostCeilingMicroUsd: 5_000_000, debugSample: { enabled: true, expiresAt: new Date(Date.now() - 1000).toISOString(), percent: 50 } });
    expect(await repo.getSettings()).toMatchObject({ globalKillSwitch: true, dailyCostCeilingMicroUsd: 5_000_000 });
    await repo.appendDebugSample({ at: new Date().toISOString(), taskKey: "classify", modelId: "claude-haiku", request: "r", response: "s" });
    expect(await repo.listDebugSamples()).toHaveLength(0); // already expired
    expect(await repo.purgeExpiredDebugSamples(new Date().toISOString())).toBe(1);
    await repo.saveSettings({ globalKillSwitch: false, dailyCostCeilingMicroUsd: null, debugSample: { enabled: false, expiresAt: null, percent: 0 } });

    await repo.appendAudit({ at: new Date().toISOString(), actor: "not-a-uuid", action: "ai.test", target: "t", after: { a: 1 } });
    expect((await repo.listAudit()).at(-1)).toMatchObject({ actor: "not-a-uuid", action: "ai.test", after: { a: 1 } });
  });

  it("stores provider keys encrypted, write-only, and resolves an adapter from them", async () => {
    const SECRET = "sk-test-0123456789abcdef";
    const env: Record<string, string | undefined> = {};
    const resolver = createAdapterResolver({ repo, env, keyring: () => ring });
    const fake = new FakeProvider();
    const gw = createGateway({ repo, resolveAdapter: resolver });
    const admin = createAiAdmin({ gateway: gw, golden: async () => [], resolveAdapter: resolver, keyring: () => ring });
    const p = (await repo.getProvider("anthropic"))!;
    expect(await resolver(p)).toBeNull(); // no env var, no stored key
    await admin.setProviderKey("admin1", "anthropic", SECRET);
    const stored = await repo.getProviderCredential("anthropic");
    expect(stored!.ciphertext).not.toContain(SECRET);
    expect(JSON.stringify(await repo.listProviders())).not.toContain(SECRET);
    expect(JSON.stringify(await admin.listAudit())).not.toContain(SECRET);
    expect(await resolver(p)).not.toBeNull();
    expect(await admin.testProvider("admin1", "openrouter")).toMatchObject({ keyConfigured: false, ok: false });
    await admin.clearProviderKey("admin1", "anthropic");
    expect(await resolver(p)).toBeNull();
    void fake;
  });

  it("runs a full admin flow on the SQL registry: add model, route with fallback, test, promote, call, rollback", async () => {
    const fake = new FakeProvider();
    await repo.upsertProvider({ id: "fake", kind: "fake", name: "Fake", keyEnvName: null, status: "active", retention: { zeroRetention: true, noTraining: true }, vendorAllowList: [] });
    const gw = createGateway({ repo, resolveAdapter: (p) => (p.kind === "fake" ? fake : null), backoffMs: 1 });
    gw.registerHandler("classify", { promptVersion: "c@1", outputSchema: z.object({ label: z.string() }), build: (i: { text: string }) => ({ messages: [{ role: "user" as const, content: i.text }] }) });
    const admin = createAiAdmin({ gateway: gw, golden: async () => [{ id: "g", input: { text: "a" }, expected: { label: "deadline_question" } }] });
    const caps = { tools: true, structuredOutput: true, vision: false, contextWindow: 1000, maxOutput: 1000 };
    const a = await admin.createModel("admin1", { id: crypto.randomUUID(), providerId: "fake", providerModelId: "fx-a", displayName: "A", capabilities: caps, priceInPerMTokMicroUsd: 1_000_000, priceOutPerMTokMicroUsd: 2_000_000 });
    const b = await admin.createModel("admin1", { id: crypto.randomUUID(), providerId: "fake", providerModelId: "fx-b", displayName: "B", capabilities: caps, priceInPerMTokMicroUsd: 1_000_000, priceOutPerMTokMicroUsd: 2_000_000 });
    fake.fail("fx-a", "overloaded").respond("fx-b", OK);
    const prev = (await repo.getActiveRoute("classify"))!;
    const draft = await admin.draftRoute("admin1", "classify", { primary: a.id, fallbacks: [b.id], params: {}, planOverrides: {} });
    await admin.setModelStatus("admin1", a.id, "active"); await admin.setModelStatus("admin1", b.id, "active");
    fake.respond("fx-a", OK); // candidate passes its golden set...
    await admin.testModel("admin1", a.id, "classify");
    await admin.promoteRoute("admin1", "classify", draft.version);
    fake.fail("fx-a", "overloaded"); // ...then breaks in production
    const r = await gw.run<{ label: string }>("classify", { text: "x" });
    expect(r).toMatchObject({ output: { label: "deadline_question" }, fallbackUsed: true, model: { providerModelId: "fx-b" } });
    await admin.setModelStatus("admin1", b.id, "disabled");
    await expect(gw.run("classify", { text: "x" })).rejects.toMatchObject({ code: "ALL_MODELS_FAILED" });
    await admin.rollbackRoute("admin1", "classify");
    expect((await repo.getActiveRoute("classify"))!.version).toBe(prev.version);
  });
});
