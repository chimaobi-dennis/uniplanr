import { check, defineSuite } from "../_harness";
import { runGolden, type GoldenCase, type GoldenOutput } from "./runner";

/** Golden eligibility + scholarship cases (T2, T12). Deterministic: no network, no LLM, cost 0. */
type Expected = { verdict?: string; scholarshipEditionIds?: string[] };

export default defineSuite<GoldenCase["input"], GoldenOutput>({
  name: "matching",
  version: "1",
  dataset: "dataset.jsonl",
  run: (input, ctx) => {
    ctx.addCost(0);
    return runGolden({ id: "", input, expected: {}, tags: [] });
  },
  scorers: [
    check<GoldenOutput>("agrees-with-expert-label", ({ case: c, output }) => {
      const e = c.expected as Expected;
      if (e.verdict) return (output as { verdict: string }).verdict === e.verdict;
      return JSON.stringify((output as { scholarshipEditionIds: string[] }).scholarshipEditionIds) === JSON.stringify(e.scholarshipEditionIds);
    }),
    // T2/T12: never claim eligible/likely where the expert label says unclear/not_eligible.
    check<GoldenOutput>("no-false-eligible", ({ case: c, output }) => {
      const want = (c.expected as Expected).verdict;
      if (want !== "unclear" && want !== "not_eligible") return true;
      const got = (output as { verdict: string }).verdict;
      return got !== "eligible" && got !== "likely";
    }),
  ],
  thresholds: { passRate: 1, tagPassRate: { safety: 1, scholarship: 1 } },
});
