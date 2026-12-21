# Eval harness (WS-Q)

Run: `npm run eval -- <suite|all> [--live] [--no-cache] [--concurrency N] [--max-cost USD] [--filter idOrTag] [--limit N] [--out dir] [--list]`
Exit codes: 0 ok · 1 threshold failed (or a case errored) · 2 usage/load error · 3 cost cap exceeded. Default mode is `fake` (no network, no spend).
Reports: `evals/.reports/<suite>.json` + `.md`; cache: `evals/.cache/` (both gitignored).

## Add a suite (you own `evals/<module>/`)
1. `evals/<module>/dataset.jsonl` (one JSON case per line; `//` comment lines allowed) or `.json` array:
   `{ "id": "unique", "input": <any>, "expected": <any>, "tags": ["edge"], "weight": 1, "meta": {} }`
2. `evals/<module>/suite.ts`:
```ts
import { defineSuite, exact, setOverlap, check, llmJudge } from "../_harness";
export default defineSuite<In, Out>({
  name: "<module>", version: "1", dataset: "dataset.jsonl",        // string | string[]
  run: (input, ctx) => myModule.fake(input),                        // ctx.mode, ctx.addCost(usd), ctx.judge
  scorers: [exact({ actual: o => o.verdict }), setOverlap({ actual: o => o.flags }), check("no-invention", ({output}) => ...)],
  thresholds: { passRate: 0.95, tagPassRate: { safety: 1 }, scorerMean: { exact: 0.95 } },
  costCapUsd: 2,                                                    // live only
  setup: (mode) => ({ judge: mode === "live" ? realJudge : undefined }),  // judge = (req)=>Promise<{score,reason}>, wire to ai.run in live
});
```
3. Scorers: `exact`, `setOverlap` (f1/recall/precision), `numericTolerance`, `check` (any programmatic invariant), `contains`, `forbids`, `llmJudge` (uses `ctx.judge`; harness never imports a provider; fake mode uses deterministic `fakeJudge`). Custom: `{ name, passAt?, informational?, score({case, output, ctx}) -> {score, pass, reason?} }`.
4. A case passes when every non-informational scorer scores >= its `passAt` (default 1; judge 0.7). Suite fails when a threshold is missed, a case errors, or the cost cap trips.
5. `npm run eval -- _example` shows a working suite. Suites in `all` = folders with `suite.ts` not starting with `_`.

## Live judge and cost (from WS-N)
`ai.run` returns `usage.costMicroUsd`: report it with `ctx.addCost(r.usage.costMicroUsd / 1e6)`.
Live judge: register the `eval.judge` task (output `{score 0..1, reason?}`) and pass `judge: (req) => ai.run("eval.judge", req, {}).then(r => r.output)` from the suite's `setup(mode)` when `mode === "live"`.
