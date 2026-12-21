/* eslint-disable @typescript-eslint/no-explicit-any -- suites are heterogeneous; variance needs any */
import type { SuiteDefinition } from "./types";

/** Identity helper that gives suite files full type inference: `export default defineSuite({...})`. */
export function defineSuite<I = any, O = any>(s: SuiteDefinition<I, O>): SuiteDefinition<I, O> {
  return s;
}

export * from "./types";
export { loadDataset } from "./dataset";
export { exact, setOverlap, numericTolerance, check, contains, forbids, llmJudge, fakeJudge } from "./scorers";
export { runSuite } from "./runner";
export type { RunOptions } from "./runner";
export { toMarkdown, writeReports } from "./report";
export { fileCache, noCache } from "./cache";
