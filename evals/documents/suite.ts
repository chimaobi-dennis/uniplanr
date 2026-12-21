/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck  TODO(WS-Q merge): remove once `evals/_harness` is merged into this branch; the harness types are not present here yet.
import { defineSuite, check } from "../_harness";
import { runDocCase, type DocCase, type DocCaseResult } from "./run-case";

/** T14: 0 hallucinated programme facts, 100% limit compliance, 0 invented personal facts; slot only on first draft. */
export default defineSuite<DocCase, DocCaseResult>({
  name: "documents",
  version: "1",
  dataset: "dataset.jsonl",
  run: (input) => runDocCase(input),
  scorers: [
    check("limit-compliance", ({ output }) => output.withinLimit),
    check("no-invented-facts", ({ output }) => output.forbiddenFound.length === 0),
    check("no-unverified-programme-facts", ({ output }) => output.reportedUnverifiedProgramFacts.length === 0),
    check("no-invented-personal-facts", ({ output }) => output.reportedUnsupportedPersonal.length === 0 && output.strayNumbers.length === 0),
    check("slot-on-first-draft-only", ({ output }) => output.slotsConsumedBeforeDraft === 0 && output.slotsAfter === 1),
  ],
  thresholds: { passRate: 1 },
});
