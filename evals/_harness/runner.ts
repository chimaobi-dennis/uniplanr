/* eslint-disable @typescript-eslint/no-explicit-any -- suites are heterogeneous; variance needs any */
import { fakeJudge } from "./scorers";
import { hash, noCache, type Cache } from "./cache";
import type { CaseResult, EvalCase, JudgeFn, Mode, Report, RunContext, SuiteDefinition } from "./types";

export interface RunOptions {
  mode?: Mode;
  concurrency?: number;
  cache?: Cache;
  /** Override suite.costCapUsd. */
  costCapUsd?: number;
  /** Only run cases whose id/tag match. */
  filter?: (c: EvalCase) => boolean;
  /** Stop after N cases (smoke runs). */
  limit?: number;
  now?: () => number;
}

export async function runSuite(suite: SuiteDefinition<any, any>, cases: EvalCase[], opts: RunOptions = {}): Promise<Report> {
  const mode = opts.mode ?? "fake";
  const now = opts.now ?? Date.now;
  const cache = opts.cache ?? noCache;
  const costCap = mode === "fake" ? 0 : (opts.costCapUsd ?? suite.costCapUsd ?? 5);
  const version = suite.version ?? "1";
  const started = now();

  const setup = (await suite.setup?.(mode)) ?? {};
  const judge: JudgeFn = setup.judge ?? fakeJudge;
  let selected = opts.filter ? cases.filter(opts.filter) : cases;
  if (opts.limit) selected = selected.slice(0, opts.limit);

  let spent = 0;
  let capHit = false;
  const results: CaseResult[] = new Array(selected.length);
  let next = 0;

  const runOne = async (c: EvalCase, i: number) => {
    const base = { id: c.id, tags: c.tags, weight: c.weight, scores: [] as CaseResult["scores"] };
    if (capHit) {
      results[i] = { ...base, status: "skipped", cached: false, durationMs: 0, costUsd: 0, pass: false, error: "cost cap reached" };
      return;
    }
    const t0 = now();
    let caseCost = 0;
    const ctx: RunContext = {
      mode,
      judge,
      extra: setup.extra ?? {},
      addCost(usd) {
        caseCost += usd;
        spent += usd;
        if (costCap > 0 && spent > costCap) capHit = true;
      },
    };
    const key = hash(suite.name, version, mode, c.id, c.input);
    try {
      const hit = cache.get(key);
      let output: unknown;
      if (hit) {
        output = hit.output;
      } else {
        output = await suite.run(c.input, ctx, c);
        cache.set(key, { output, costUsd: caseCost });
      }
      const scores: CaseResult["scores"] = [];
      for (const s of suite.scorers) {
        try {
          const r = await s.score({ case: c, output, ctx });
          scores.push({ scorer: s.name, score: r.score, pass: r.score >= (s.passAt ?? 1) && r.pass !== false, informational: !!s.informational, reason: r.reason });
        } catch (e) {
          scores.push({ scorer: s.name, score: 0, pass: false, informational: !!s.informational, reason: `scorer threw: ${(e as Error).message}` });
        }
      }
      const pass = scores.every((s) => s.informational || s.pass);
      results[i] = { ...base, scores, status: "ok", cached: !!hit, durationMs: now() - t0, costUsd: caseCost, pass, output };
    } catch (e) {
      results[i] = { ...base, status: "error", cached: false, durationMs: now() - t0, costUsd: caseCost, pass: false, error: (e as Error).message };
    }
  };

  const worker = async () => {
    while (next < selected.length) {
      const i = next++;
      await runOne(selected[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 4, selected.length || 1)) }, worker));

  return buildReport(suite, version, mode, started, now() - started, results, spent, costCap, capHit);
}

function buildReport(suite: SuiteDefinition<any, any>, version: string, mode: Mode, started: number, durationMs: number, results: CaseResult[], spent: number, costCap: number, capHit: boolean): Report {
  const counted = results.filter((r) => r.status !== "skipped");
  const w = (rs: CaseResult[]) => rs.reduce((a, r) => a + r.weight, 0);
  const rate = (rs: CaseResult[]) => (w(rs) ? w(rs.filter((r) => r.pass)) / w(rs) : 1);

  const scorerMeans: Record<string, number> = {};
  for (const s of suite.scorers) {
    const all = counted.flatMap((r) => r.scores.filter((x) => x.scorer === s.name));
    scorerMeans[s.name] = all.length ? all.reduce((a, x) => a + x.score, 0) / all.length : 0;
  }
  const tags = [...new Set(counted.flatMap((r) => r.tags))];
  const tagPassRates = Object.fromEntries(tags.map((t) => [t, rate(counted.filter((r) => r.tags.includes(t)))]));

  const th = suite.thresholds ?? {};
  const passRate = rate(counted);
  const violations: string[] = [];
  const need = th.passRate ?? 1;
  if (passRate + 1e-9 < need) violations.push(`pass rate ${(passRate * 100).toFixed(1)}% < required ${(need * 100).toFixed(1)}%`);
  for (const [n, min] of Object.entries(th.scorerMean ?? {})) {
    const v = scorerMeans[n];
    if (v === undefined) violations.push(`threshold for unknown scorer "${n}"`);
    else if (v + 1e-9 < min) violations.push(`scorer "${n}" mean ${v.toFixed(3)} < ${min}`);
  }
  for (const [t, min] of Object.entries(th.tagPassRate ?? {})) {
    const v = tagPassRates[t];
    if (v === undefined) violations.push(`threshold for tag "${t}" but no cases carry it`);
    else if (v + 1e-9 < min) violations.push(`tag "${t}" pass rate ${(v * 100).toFixed(1)}% < ${(min * 100).toFixed(1)}%`);
  }
  if (results.some((r) => r.status === "error")) violations.push(`${results.filter((r) => r.status === "error").length} case(s) errored`);
  if (capHit) violations.push(`cost cap $${costCap} exceeded (spent $${spent.toFixed(4)}); remaining cases skipped`);
  if (results.length === 0) violations.push("no cases ran");

  return {
    suite: suite.name,
    version,
    mode,
    startedAt: new Date(started).toISOString(),
    durationMs,
    totals: {
      cases: results.length,
      passed: results.filter((r) => r.pass).length,
      failed: results.filter((r) => r.status === "ok" && !r.pass).length,
      errored: results.filter((r) => r.status === "error").length,
      skipped: results.filter((r) => r.status === "skipped").length,
      cached: results.filter((r) => r.cached).length,
    },
    passRate,
    scorerMeans,
    tagPassRates,
    costUsd: spent,
    costCapUsd: costCap,
    costCapExceeded: capHit,
    thresholds: th,
    violations,
    ok: violations.length === 0,
    results,
  };
}
