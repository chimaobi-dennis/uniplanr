import { describe, expect, it, vi } from "vitest";
import { GatewayError } from "../errors";
import { OK, setup } from "./helpers";

const input = { text: "when is the deadline" };

describe("ai.run", () => {
  it("validates structured output and meters cost from model prices", async () => {
    const { gateway, fake, repo } = await setup();
    fake.respond("fake-primary", OK, { inputTokens: 1000, outputTokens: 500 });
    const r = await gateway.run<{ label: string }>("classify", input, { userId: "u1", plan: "free" });
    expect(r.output).toEqual({ label: "deadline_question" });
    // 1000 * $3/Mtok + 500 * $15/Mtok = $0.0105 = 10_500 micro-USD, exactly.
    expect(r.usage).toEqual({ inputTokens: 1000, outputTokens: 500, costMicroUsd: 10_500 });
    expect(r.promptVersion).toBe("classify@1");
    const [u] = await repo.queryUsage();
    expect(u).toMatchObject({ taskKey: "classify", modelId: "fake-primary", success: true, fallbackUsed: false, costMicroUsd: 10_500, userId: "u1" });
  });

  it("every call carries a task key and a usage record, including failures", async () => {
    const { gateway, fake, repo } = await setup();
    fake.fail("fake-primary", "overloaded").fail("fake-fallback", "overloaded");
    await expect(gateway.run("classify", input)).rejects.toMatchObject({ code: "ALL_MODELS_FAILED" });
    const us = await repo.queryUsage();
    expect(us).toHaveLength(1);
    expect(us[0]).toMatchObject({ taskKey: "classify", success: false, errorClass: "overloaded" });
  });

  it("fails over from a broken primary in under 3s with no error to the caller", async () => {
    const { gateway, fake } = await setup();
    fake.fail("fake-primary", "overloaded", 529).respond("fake-fallback", OK);
    const t0 = Date.now();
    const r = await gateway.run("classify", input);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.model.id).toBe("fake-fallback");
    expect(r.fallbackUsed).toBe(true);
    expect(fake.callsTo("fake-primary")).toBe(2); // one same-model retry, then fallback
  });

  it("fails over from a hung primary after the route timeout (< 3s)", async () => {
    const { gateway, fake, repo } = await setup();
    const v = await repo.addRouteVersion({ taskKey: "classify", createdBy: "t", note: "", status: "draft", config: { primary: "fake-primary", fallbacks: ["fake-fallback"], params: { timeoutMs: 300 }, planOverrides: {} } });
    await repo.activateRouteVersion("classify", v.version);
    fake.hang("fake-primary").respond("fake-fallback", OK);
    const t0 = Date.now();
    const r = await gateway.run("classify", input);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.model.id).toBe("fake-fallback");
  });

  it("does not retry auth errors on the same model", async () => {
    const { gateway, fake } = await setup();
    fake.fail("fake-primary", "auth", 401).respond("fake-fallback", OK);
    await gateway.run("classify", input);
    expect(fake.callsTo("fake-primary")).toBe(1);
  });

  it("repairs invalid JSON once on the same model, metering both calls", async () => {
    const { gateway, fake } = await setup();
    fake.script("fake-primary", (_r, n) => ({ text: n === 0 ? "not json at all" : "```json\n" + OK + "\n```", inputTokens: 100, outputTokens: 10 }));
    const r = await gateway.run("classify", input);
    expect(r.output).toEqual({ label: "deadline_question" });
    expect(r.model.id).toBe("fake-primary");
    expect(fake.callsTo("fake-primary")).toBe(2);
    expect(r.usage.inputTokens).toBe(200);
  });

  it("falls back when the repair also fails, and errors when nothing validates", async () => {
    const { gateway, fake } = await setup();
    fake.respond("fake-primary", "nope").respond("fake-fallback", '{"wrong":1}');
    await expect(gateway.run("classify", input)).rejects.toMatchObject({ code: "ALL_MODELS_FAILED" });
    expect(fake.callsTo("fake-primary")).toBe(2);
    expect(fake.callsTo("fake-fallback")).toBe(2);
  });

  it("opens the circuit after repeated failures, alerts once, and probes after the cooldown", async () => {
    let clock = 1_000_000;
    const onOpen = vi.fn();
    const { gateway, fake } = await setup({ deps: { now: () => clock, breaker: { failureThreshold: 2, cooldownMs: 30_000, onOpen } } });
    fake.fail("fake-primary", "overloaded").respond("fake-fallback", OK);
    await gateway.run("classify", input); // primary fails twice (call + retry) -> opens
    expect(onOpen).toHaveBeenCalledTimes(1);
    const before = fake.callsTo("fake-primary");
    await gateway.run("classify", input);
    await gateway.run("classify", input);
    expect(fake.callsTo("fake-primary")).toBe(before); // out of rotation
    clock += 31_000;
    fake.respond("fake-primary", OK);
    const r = await gateway.run("classify", input); // half-open probe succeeds
    expect(r.model.id).toBe("fake-primary");
    expect(gateway.breaker.isOpen("fake-primary")).toBe(false);
  });

  it("stops using a model the moment it is disabled", async () => {
    const { gateway, fake, repo } = await setup();
    fake.respond("fake-primary", OK).respond("fake-fallback", OK);
    expect((await gateway.run("classify", input)).model.id).toBe("fake-primary");
    const m = (await repo.getModel("fake-primary"))!;
    await repo.upsertModel({ ...m, status: "disabled" });
    expect((await gateway.run("classify", input)).model.id).toBe("fake-fallback");
  });

  it("skips models lacking the task's capabilities", async () => {
    const { gateway, fake, repo } = await setup();
    fake.respond("fake-primary", "hi").respond("fake-fallback", "hi");
    const m = (await repo.getModel("fake-primary"))!;
    await repo.upsertModel({ ...m, capabilities: { ...m.capabilities, tools: false } });
    gateway.registerHandler("chat.main", { promptVersion: "x", build: (i: { text: string }) => ({ messages: [{ role: "user" as const, content: i.text }] }) });
    expect((await gateway.run("chat.main", input)).model.id).toBe("fake-fallback");
  });

  it("honours per-plan overrides and canary routing", async () => {
    const { gateway, fake, repo } = await setup();
    fake.respond("fake-primary", OK).respond("fake-fallback", OK);
    const v = await repo.addRouteVersion({ taskKey: "classify", createdBy: "t", note: "", status: "draft", config: { primary: "fake-primary", fallbacks: [], params: {}, planOverrides: { premium: { primary: "fake-fallback", fallbacks: [] } } } });
    await repo.activateRouteVersion("classify", v.version);
    expect((await gateway.run("classify", input, { plan: "premium" })).model.id).toBe("fake-fallback");
    expect((await gateway.run("classify", input, { plan: "free" })).model.id).toBe("fake-primary");
    const c = await repo.addRouteVersion({ taskKey: "classify", createdBy: "t", note: "", status: "draft", config: { primary: "fake-primary", fallbacks: [], params: {}, planOverrides: {}, canary: { modelId: "fake-fallback", percent: 100 } } });
    await repo.activateRouteVersion("classify", c.version);
    expect((await gateway.run("classify", input, { requestId: "r1" })).model.id).toBe("fake-fallback");
  });

  it("caps output tokens per call", async () => {
    const { gateway, fake } = await setup();
    let seen = 0;
    fake.script("fake-primary", (req) => { seen = req.maxOutputTokens; return { text: OK }; });
    await gateway.run("classify", input);
    expect(seen).toBe(256);
  });

  it("enforces budget hook, run cap, kill switch and invalid input", async () => {
    const recorded: unknown[] = [];
    const { gateway, fake, repo } = await setup({ budget: { checkBudget: async (r) => ({ allowed: r.plan !== "free" }), recordUsage: async (u) => void recorded.push(u) } });
    fake.respond("fake-primary", OK);
    await expect(gateway.run("classify", input, { plan: "free" })).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    await gateway.run("classify", input, { plan: "pro" });
    expect(recorded).toHaveLength(1);
    const run = { capMicroUsd: 1, spentMicroUsd: 0 };
    await expect(gateway.run("classify", input, { plan: "pro", runBudget: run })).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    await repo.saveSettings({ globalKillSwitch: true, dailyCostCeilingMicroUsd: null, debugSample: { enabled: false, expiresAt: null, percent: 0 } });
    await expect(gateway.run("classify", input, { plan: "pro" })).rejects.toMatchObject({ code: "AI_DISABLED" });
    await expect(gateway.run("classify", { nope: 1 })).rejects.toBeInstanceOf(GatewayError);
  });

  it("adds each call's cost to the caller's run budget", async () => {
    const { gateway, fake } = await setup();
    fake.respond("fake-primary", OK, { inputTokens: 1000, outputTokens: 500 });
    const runBudget = { capMicroUsd: 1_000_000, spentMicroUsd: 0 };
    await gateway.run("classify", input, { runBudget });
    expect(runBudget.spentMicroUsd).toBe(10_500);
  });

  it("keeps prompts and outputs out of the usage log and logger", async () => {
    const lines: string[] = [];
    const logger = { info: (e: string, f: object) => void lines.push(e + JSON.stringify(f)), warn: (e: string, f: object) => void lines.push(e + JSON.stringify(f)) };
    const { gateway, fake, repo } = await setup({ deps: { logger } });
    fake.respond("fake-primary", OK);
    await gateway.run("classify", { text: "my email is jane@example.com" });
    expect(lines.join("\n")).not.toContain("jane@example.com");
    expect(JSON.stringify(await repo.queryUsage())).not.toContain("jane@example.com");
  });
});

describe("ai.stream", () => {
  const collect = async (it: AsyncIterable<{ type: string }>) => { const out = []; for await (const e of it) out.push(e); return out; };

  it("streams text then a done event with metered usage", async () => {
    const { gateway, fake } = await setup();
    fake.respond("fake-primary", "hello there student", { inputTokens: 10, outputTokens: 4 });
    const evs = await collect(gateway.stream("chat.light", { text: "hi" }));
    expect(evs.filter((e) => e.type === "text").map((e) => (e as unknown as { delta: string }).delta).join("")).toBe("hello there student");
    expect(evs.at(-1)).toMatchObject({ type: "done", usage: { inputTokens: 10, outputTokens: 4, costMicroUsd: 90 } });
  });

  it("falls back before the first token", async () => {
    const { gateway, fake } = await setup();
    fake.fail("fake-primary", "overloaded").respond("fake-fallback", "fallback answer");
    const evs = await collect(gateway.stream("chat.light", { text: "hi" }));
    expect(evs.at(-1)).toMatchObject({ type: "done", fallbackUsed: true, model: { id: "fake-fallback" } });
    expect(evs.some((e) => e.type === "error")).toBe(false);
  });

  it("fails cleanly (no silent fallback) after the first token", async () => {
    const { gateway, fake } = await setup();
    fake.script("fake-primary", () => ({ text: "x" }));
    fake.respond("fake-fallback", "should not be used");
    const adapter = fake;
    const orig = adapter.stream.bind(adapter);
    adapter.stream = async function* (req) {
      if (req.providerModelId === "fake-primary") { yield { type: "text", delta: "partial " }; throw new Error("socket reset"); }
      yield* orig(req);
    };
    const evs = await collect(gateway.stream("chat.light", { text: "hi" }));
    expect(evs.map((e) => e.type)).toEqual(["text", "error"]);
    expect(evs[1]).toMatchObject({ code: "STREAM_INTERRUPTED", retryable: true });
    expect(fake.callsTo("fake-fallback")).toBe(0);
  });
});
