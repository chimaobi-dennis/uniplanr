import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createAiAdmin, type GoldenSource } from "../admin";
import { redact } from "../privacy";
import { seedRegistry } from "../seed";
import { InMemoryAiRegistry } from "../registry/memory";
import { validateRouteConfig } from "../registry/validate";
import { OK, setup } from "./helpers";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/openrouter-models.json", import.meta.url), "utf8"));
const golden: GoldenSource = async () => [
  { id: "g1", input: { text: "a" }, expected: { label: "deadline_question" } },
  { id: "g2", input: { text: "b" }, expected: { label: "deadline_question" } },
];

async function admin() {
  const t = await setup();
  await t.repo.upsertProvider({ id: "openrouter", kind: "openrouter", name: "OpenRouter", keyEnvName: "OPENROUTER_API_KEY", status: "active", retention: { zeroRetention: false, noTraining: true }, vendorAllowList: ["anthropic"] });
  return { ...t, admin: createAiAdmin({ gateway: t.gateway, golden, now: () => Date.now() }) };
}

describe("admin services", () => {
  it("syncs OpenRouter models from a fixture as drafts, honouring the vendor allow-list", async () => {
    const { admin: a } = await admin();
    const r = await a.syncOpenRouterModels("admin1", "openrouter", async () => fixture);
    expect(r).toEqual({ created: 2, updated: 0, skipped: 1 });
    const ms = await a.listModels();
    const m = ms.find((x) => x.providerModelId === "anthropic/vendor-model-a")!;
    expect(m).toMatchObject({ status: "draft", priceInPerMTokMicroUsd: 3_000_000, priceOutPerMTokMicroUsd: 15_000_000 });
    expect(m.capabilities).toMatchObject({ tools: true, structuredOutput: true, vision: true });
    expect(ms.some((x) => x.providerModelId.startsWith("unlisted/"))).toBe(false);
    expect((await a.syncOpenRouterModels("admin1", "openrouter", async () => fixture)).updated).toBe(2);
  });

  it("rejects routes whose models lack required capabilities", async () => {
    const { admin: a, repo } = await admin();
    const m = (await repo.getModel("fake-fallback"))!;
    await repo.upsertModel({ ...m, capabilities: { ...m.capabilities, tools: false } });
    await expect(a.draftRoute("admin1", "chat.main", { primary: "fake-primary", fallbacks: ["fake-fallback"], params: {}, planOverrides: {} })).rejects.toMatchObject({ code: "ROUTE_INVALID" });
    expect(validateRouteConfig("chat.main", { primary: "ghost", fallbacks: [], params: {}, planOverrides: {} }, await repo.listModels())[0]?.problem).toBe("unknown_model");
  });

  it("tests a model against the golden set and gates promotion on it; rollback restores the previous route", async () => {
    const { admin: a, fake, repo } = await admin();
    await a.createModel("admin1", { id: "cand", providerId: "fake", providerModelId: "cand", displayName: "Cand", capabilities: { tools: true, structuredOutput: true, vision: false, contextWindow: 1000, maxOutput: 1000 }, priceInPerMTokMicroUsd: 500_000, priceOutPerMTokMicroUsd: 1_000_000 });
    fake.respond("fake-primary", OK).respond("cand", '{"label":"wrong"}');
    const draft = await a.draftRoute("admin1", "classify", { primary: "cand", fallbacks: ["fake-primary"], params: {}, planOverrides: {} }, "try cand");
    await a.setModelStatus("admin1", "cand", "active");
    await expect(a.promoteRoute("admin1", "classify", draft.version)).rejects.toMatchObject({ code: "ROUTE_INVALID" }); // untested
    const bad = await a.testModel("admin1", "cand", "classify");
    expect(bad).toMatchObject({ passRate: 0, baseline: { modelId: "fake-primary", passRate: 1 } });
    await expect(a.promoteRoute("admin1", "classify", draft.version)).rejects.toMatchObject({ code: "ROUTE_INVALID" });
    fake.respond("cand", OK);
    expect((await a.testModel("admin1", "cand", "classify")).passRate).toBe(1);
    const before = (await repo.getActiveRoute("classify"))!.version;
    await a.promoteRoute("admin1", "classify", draft.version);
    expect((await repo.getActiveRoute("classify"))!.config.primary).toBe("cand");
    await a.rollbackRoute("admin1", "classify");
    expect((await repo.getActiveRoute("classify"))!.version).toBe(before);
    expect((await a.listAudit()).map((e) => e.action)).toEqual(expect.arrayContaining(["ai.route.promote", "ai.route.rollback", "ai.model.test"]));
  });

  it("rejects a key pasted where an env var name belongs", async () => {
    const { admin: a } = await admin();
    await expect(a.upsertProvider("admin1", { id: "x", kind: "anthropic", name: "X", keyEnvName: "sk-ant-abc123", status: "active", retention: { zeroRetention: true, noTraining: true }, vendorAllowList: [] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("summarises usage and health; debug sampling is time-boxed to an hour", async () => {
    const { admin: a, gateway, fake } = await admin();
    fake.respond("fake-primary", OK, { inputTokens: 1000, outputTokens: 500 });
    await gateway.run("classify", { text: "x" }, { plan: "pro" });
    const [row] = await a.usageSummary({ groupBy: "task" });
    expect(row).toMatchObject({ key: "classify", calls: 1, costMicroUsd: 10_500 });
    expect((await a.health()).models[0]).toMatchObject({ modelId: "fake-primary", errorRate: 0 });
    const s = await a.updateSettings("admin1", { debugSample: { enabled: true, expiresAt: new Date(Date.now() + 10 * 3600_000).toISOString(), percent: 100 } });
    expect(Date.parse(s.debugSample.expiresAt!)).toBeLessThanOrEqual(Date.now() + 3600_000 + 1000);
    await gateway.run("classify", { text: "mail me at bob@example.com" });
    const samples = await a.listDebugSamples();
    expect(samples).toHaveLength(1);
    expect(JSON.stringify(samples)).not.toContain("bob@example.com");
  });
});

describe("seed and privacy", () => {
  it("seed routes satisfy every task's capability requirements", async () => {
    const repo = new InMemoryAiRegistry();
    await seedRegistry(repo);
    const models = await repo.listModels();
    for (const r of await repo.listActiveRoutes()) expect(validateRouteConfig(r.taskKey, r.config, models), r.taskKey).toEqual([]);
  });
  it("redacts emails, phones and secrets", () => {
    expect(redact("a@b.co +234 803 123 4567 sk-abcdefghijklmnop")).toBe("[email] [number] [secret]");
  });
});
