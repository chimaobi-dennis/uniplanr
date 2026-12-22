import { z } from "zod";

/** One dataset row. JSONL: one JSON object per line. JSON: an array of these. */
export const CaseSchema = z.object({
  /** Unique within the dataset. Stable ids keep the cache and reports comparable. */
  id: z.string().min(1),
  /** What the system under test receives. Any JSON. */
  input: z.unknown(),
  /** What a correct answer looks like. Meaning is up to the scorers you attach. */
  expected: z.unknown().optional(),
  /** Free-form labels for per-tag thresholds, e.g. ["edge", "pg"]. */
  tags: z.array(z.string()).default([]),
  /** Weight in the weighted pass rate. Default 1. */
  weight: z.number().positive().default(1),
  /** Notes, provenance, anything scorers want. Never sent to the system under test. */
  meta: z.record(z.string(), z.unknown()).optional(),
});
export type EvalCase = z.infer<typeof CaseSchema>;

export type Mode = "fake" | "live";

export interface ScoreResult {
  /** 0..1 */
  score: number;
  pass: boolean;
  reason?: string;
}

export interface RunContext {
  mode: Mode;
  /** Report model spend (USD) for this case; counted against the cost cap. */
  addCost(usd: number): void;
  /** Judge function injected by the suite (see `JudgeFn`). Always set; a deterministic fake in fake mode. */
  judge: JudgeFn;
  /** Anything the suite's `setup` returned. */
  extra: Record<string, unknown>;
}

export interface JudgeRequest {
  rubric: string;
  input: unknown;
  output: unknown;
  expected?: unknown;
}
export interface JudgeResult {
  score: number;
  reason?: string;
}
/**
 * The LLM judge is a plain function so the harness never touches a provider.
 * In live mode the suite wires it to `ai.run("eval.judge", ...)` (WS-N); in fake mode use `fakeJudge`.
 */
export type JudgeFn = (req: JudgeRequest) => Promise<JudgeResult>;

export interface Scorer<O = unknown> {
  /** Unique name within the suite; appears in reports and thresholds. */
  name: string;
  /** Minimum score for the case to pass on this scorer. Default 1. */
  passAt?: number;
  /** If true, a scorer error or fail never fails the case (reported only). */
  informational?: boolean;
  score(args: { case: EvalCase; output: O; ctx: RunContext }): ScoreResult | Promise<ScoreResult>;
}

export interface Thresholds {
  /** Weighted share of cases that pass all non-informational scorers. Default 1 (all). */
  passRate?: number;
  /** Mean score per scorer, e.g. { exact: 0.95 }. */
  scorerMean?: Record<string, number>;
  /** Pass rate required for cases carrying a tag, e.g. { safety: 1 }. */
  tagPassRate?: Record<string, number>;
}

export interface SuiteDefinition<I = unknown, O = unknown> {
  /** Suite name, equals the folder under evals/, e.g. "matching". */
  name: string;
  /** Bump to invalidate the cache when the system under test changes meaningfully. */
  version?: string;
  /** Path to dataset file(s), relative to the suite folder. .jsonl or .json. */
  dataset: string | string[];
  /** The system under test. Must be pure of real network in fake mode. */
  run(input: I, ctx: RunContext, c: EvalCase): O | Promise<O>;
  scorers: Scorer<O>[];
  thresholds?: Thresholds;
  /** Hard cap on total spend (USD) for one run in live mode. Default 5. Fake mode is always 0. */
  costCapUsd?: number;
  /** Provide the judge and any shared fixtures. Called once per run. */
  setup?(mode: Mode): Promise<{ judge?: JudgeFn; extra?: Record<string, unknown> }> | { judge?: JudgeFn; extra?: Record<string, unknown> };
}

export interface CaseResult {
  id: string;
  tags: string[];
  weight: number;
  status: "ok" | "error" | "skipped";
  cached: boolean;
  durationMs: number;
  costUsd: number;
  pass: boolean;
  error?: string;
  output?: unknown;
  scores: Array<{ scorer: string; score: number; pass: boolean; informational: boolean; reason?: string }>;
}

export interface Report {
  suite: string;
  version: string;
  mode: Mode;
  startedAt: string;
  durationMs: number;
  totals: { cases: number; passed: number; failed: number; errored: number; skipped: number; cached: number };
  passRate: number;
  scorerMeans: Record<string, number>;
  tagPassRates: Record<string, number>;
  costUsd: number;
  costCapUsd: number;
  costCapExceeded: boolean;
  thresholds: Thresholds;
  violations: string[];
  ok: boolean;
  results: CaseResult[];
}

export const EXIT = { OK: 0, THRESHOLD: 1, USAGE: 2, COST_CAP: 3 } as const;
