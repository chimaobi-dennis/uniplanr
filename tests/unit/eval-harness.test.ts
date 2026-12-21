import { describe, expect, it } from "vitest";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, exact, fakeJudge, llmJudge, loadDataset, numericTolerance, runSuite, setOverlap, toMarkdown, defineSuite, noCache } from "../../evals/_harness";
import example from "../../evals/_example/suite";

const mk = (id: string, input: unknown, expected?: unknown, tags: string[] = []) => ({ id, input, expected, tags, weight: 1 });

describe("dataset loader", () => {
  const dir = mkdtempSync(join(tmpdir(), "evals-"));
  it("loads jsonl with comments and rejects duplicates/bad json", () => {
    const f = join(dir, "a.jsonl");
    writeFileSync(f, '// c\n{"id":"a","input":1}\n\n{"id":"b","input":2,"tags":["x"]}\n');
    expect(loadDataset(f).map((c) => c.id)).toEqual(["a", "b"]);
    writeFileSync(f, '{"id":"a","input":1}\n{"id":"a","input":2}\n');
    expect(() => loadDataset(f)).toThrow(/duplicate/);
    writeFileSync(f, "{oops\n");
    expect(() => loadDataset(f)).toThrow(/invalid JSON/);
  });
  it("loads json arrays", () => {
    const f = join(dir, "a.json");
    writeFileSync(f, JSON.stringify([{ id: "z", input: {} }]));
    expect(loadDataset(f)).toHaveLength(1);
  });
});

describe("scorers", () => {
  const c = mk("1", null, { sum: 3, set: ["a", "b"] }) as never;
  const ctx = { mode: "fake", addCost() {}, judge: fakeJudge, extra: {} } as never;
  it("exact ignores key order", () => {
    const s = exact({ expected: () => ({ a: 1, b: 2 }) });
    expect(s.score({ case: c, output: { b: 2, a: 1 }, ctx })).toMatchObject({ pass: true });
  });
  it("setOverlap computes f1", async () => {
    const s = setOverlap<string[]>({ actual: (o) => o, expected: () => ["a", "b"], passAt: 0.6 });
    const r = await s.score({ case: c, output: ["a", "x"], ctx });
    expect(r.score).toBeCloseTo(0.5);
    expect(r.pass).toBe(false);
  });
  it("numericTolerance", () => {
    const s = numericTolerance<number>({ expected: () => 10, rel: 0.1 });
    expect(s.score({ case: c, output: 10.9, ctx })).toMatchObject({ pass: true });
    expect(s.score({ case: c, output: 12, ctx })).toMatchObject({ pass: false });
  });
  it("llmJudge uses injected judge", async () => {
    const s = llmJudge({ rubric: "r" });
    const r = await s.score({ case: c, output: "x", ctx: { ...(ctx as object), judge: async () => ({ score: 0.9, reason: "ok" }) } as never });
    expect(r).toMatchObject({ score: 0.9, pass: true });
  });
});

describe("runner", () => {
  const base = { name: "t", dataset: "x", scorers: [exact<number>({ expected: ({ case: c }) => c.expected })] };
  it("passes and fails on thresholds", async () => {
    const suite = defineSuite<number, number>({ ...base, run: (i) => i, thresholds: { passRate: 0.9 } });
    const ok = await runSuite(suite, [mk("a", 1, 1), mk("b", 2, 2)].map((x) => x as never), { cache: noCache });
    expect(ok.ok).toBe(true);
    const bad = await runSuite(suite, [mk("a", 1, 1), mk("b", 2, 3)].map((x) => x as never), { cache: noCache });
    expect(bad.ok).toBe(false);
    expect(toMarkdown(bad)).toContain("FAIL");
  });
  it("records case errors as failures", async () => {
    const suite = defineSuite<number, number>({ ...base, run: () => { throw new Error("boom"); } });
    const r = await runSuite(suite, [mk("a", 1, 1) as never], { cache: noCache });
    expect(r.totals.errored).toBe(1);
    expect(r.ok).toBe(false);
  });
  it("enforces cost cap in live mode and skips the rest", async () => {
    const suite = defineSuite<number, number>({ ...base, run: (i, ctx) => (ctx.addCost(1), i) });
    const cases = [1, 2, 3, 4].map((n) => mk(`c${n}`, n, n) as never);
    const r = await runSuite(suite, cases, { mode: "live", costCapUsd: 1.5, concurrency: 1, cache: noCache });
    expect(r.costCapExceeded).toBe(true);
    expect(r.totals.skipped).toBeGreaterThan(0);
    expect(r.ok).toBe(false);
  });
  it("caches outputs between runs", async () => {
    let calls = 0;
    const store = new Map<string, never>();
    const cache = { get: (k: string) => store.get(k) as never, set: (k: string, v: never) => void store.set(k, v) };
    const suite = defineSuite<number, number>({ ...base, run: (i) => (calls++, i) });
    const cases = [mk("a", 1, 1) as never];
    await runSuite(suite, cases, { cache });
    const r2 = await runSuite(suite, cases, { cache });
    expect(calls).toBe(1);
    expect(r2.totals.cached).toBe(1);
  });
  it("tag thresholds are enforced", async () => {
    const suite = defineSuite<number, number>({ ...base, run: (i) => i, thresholds: { passRate: 0, tagPassRate: { safety: 1 } } });
    const r = await runSuite(suite, [mk("a", 1, 2, ["safety"]) as never, mk("b", 1, 1) as never], { cache: noCache });
    expect(r.ok).toBe(false);
    expect(r.violations.join()).toContain("safety");
  });
});

describe("example suite", () => {
  it("passes end to end", async () => {
    const cases = loadDataset(join(__dirname, "../../evals/_example/dataset.jsonl"));
    const r = await runSuite(example, cases, { cache: noCache });
    expect(r.violations).toEqual([]);
  });
});

describe("check scorer", () => {
  it("accepts boolean", async () => {
    const r = await check("c", () => true).score({ case: mk("1", 1) as never, output: 1, ctx: {} as never });
    expect(r.pass).toBe(true);
  });
});
