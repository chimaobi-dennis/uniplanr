import type { EvalCase, JudgeFn, RunContext, Scorer, ScoreResult } from "./types";

type Pick<O> = (args: { case: EvalCase; output: O }) => unknown;
const byExpected = <O>(): Pick<O> => ({ case: c }) => c.expected;

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Deep equality (key order ignored). `pick` selects the actual value from the output (default: whole output). */
export function exact<O = unknown>(opts: { name?: string; actual?: (o: O) => unknown; expected?: Pick<O> } = {}): Scorer<O> {
  const expected = opts.expected ?? byExpected<O>();
  return {
    name: opts.name ?? "exact",
    score({ case: c, output }) {
      const a = opts.actual ? opts.actual(output) : output;
      const e = expected({ case: c, output });
      const pass = stable(a) === stable(e);
      return { score: pass ? 1 : 0, pass, reason: pass ? undefined : `expected ${stable(e)}, got ${stable(a)}` };
    },
  };
}

/** Precision/recall/F1 over sets of strings. Score = F1 (or recall / precision). Passes at `passAt` (default 1). */
export function setOverlap<O = unknown>(opts: {
  name?: string;
  actual: (o: O) => Iterable<string>;
  expected?: (c: EvalCase) => Iterable<string>;
  metric?: "f1" | "recall" | "precision";
  passAt?: number;
}): Scorer<O> {
  return {
    name: opts.name ?? "set-overlap",
    passAt: opts.passAt ?? 1,
    score({ case: c, output }) {
      const a = new Set(opts.actual(output));
      const e = new Set(opts.expected ? opts.expected(c) : (c.expected as string[]));
      const hit = [...a].filter((x) => e.has(x)).length;
      const precision = a.size ? hit / a.size : e.size ? 0 : 1;
      const recall = e.size ? hit / e.size : 1;
      const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
      const score = opts.metric === "recall" ? recall : opts.metric === "precision" ? precision : f1;
      const missing = [...e].filter((x) => !a.has(x));
      const extra = [...a].filter((x) => !e.has(x));
      return {
        score,
        pass: score >= (opts.passAt ?? 1),
        reason: missing.length || extra.length ? `missing [${missing}] extra [${extra}]` : undefined,
      };
    },
  };
}

/** |actual - expected| <= abs, or <= rel * |expected|. */
export function numericTolerance<O = unknown>(opts: {
  name?: string;
  actual?: (o: O) => number;
  expected?: (c: EvalCase) => number;
  abs?: number;
  rel?: number;
}): Scorer<O> {
  return {
    name: opts.name ?? "numeric",
    score({ case: c, output }) {
      const a = opts.actual ? opts.actual(output) : (output as number);
      const e = opts.expected ? opts.expected(c) : (c.expected as number);
      const tol = Math.max(opts.abs ?? 0, (opts.rel ?? 0) * Math.abs(e));
      const diff = Math.abs(a - e);
      const pass = Number.isFinite(a) && diff <= tol;
      return { score: pass ? 1 : 0, pass, reason: pass ? undefined : `|${a} - ${e}| = ${diff} > ${tol}` };
    },
  };
}

/** Programmatic check: return true/false, a score 0..1, or a full result. Use for invariants ("no invented facts", "length <= 200"). */
export function check<O = unknown>(
  name: string,
  fn: (args: { case: EvalCase; output: O; ctx: RunContext }) => boolean | number | ScoreResult | Promise<boolean | number | ScoreResult>,
  opts: { passAt?: number; informational?: boolean } = {},
): Scorer<O> {
  return {
    name,
    passAt: opts.passAt,
    informational: opts.informational,
    async score(args) {
      const r = await fn(args);
      if (typeof r === "boolean") return { score: r ? 1 : 0, pass: r };
      if (typeof r === "number") return { score: r, pass: r >= (opts.passAt ?? 1) };
      return r;
    },
  };
}

/** Output must contain every substring / match every regex. Case-insensitive for strings. */
export function contains<O = string>(opts: { name?: string; text?: (o: O) => string; needles: (c: EvalCase) => Array<string | RegExp> }): Scorer<O> {
  return {
    name: opts.name ?? "contains",
    score({ case: c, output }) {
      const text = opts.text ? opts.text(output) : String(output);
      const missing = opts.needles(c).filter((n) => (typeof n === "string" ? !text.toLowerCase().includes(n.toLowerCase()) : !n.test(text)));
      return { score: missing.length ? 0 : 1, pass: !missing.length, reason: missing.length ? `missing ${missing.join(", ")}` : undefined };
    },
  };
}

/** Output must NOT match any pattern. For leak/injection/invented-fact guards. */
export function forbids<O = string>(opts: { name?: string; text?: (o: O) => string; patterns: Array<string | RegExp> }): Scorer<O> {
  return {
    name: opts.name ?? "forbids",
    score({ output }) {
      const text = opts.text ? opts.text(output) : String(output);
      const hit = opts.patterns.filter((p) => (typeof p === "string" ? text.toLowerCase().includes(p.toLowerCase()) : p.test(text)));
      return { score: hit.length ? 0 : 1, pass: !hit.length, reason: hit.length ? `matched ${hit.join(", ")}` : undefined };
    },
  };
}

/**
 * LLM-as-judge. The judge function comes from the run context (`ctx.judge`), injected by the suite's `setup`.
 * The harness never imports a provider SDK; in live mode wire it to `ai.run` from WS-N.
 */
export function llmJudge<O = unknown>(opts: { name?: string; rubric: string | ((c: EvalCase) => string); passAt?: number; judge?: JudgeFn }): Scorer<O> {
  return {
    name: opts.name ?? "llm-judge",
    passAt: opts.passAt ?? 0.7,
    async score({ case: c, output, ctx }) {
      const judge = opts.judge ?? ctx.judge;
      const rubric = typeof opts.rubric === "function" ? opts.rubric(c) : opts.rubric;
      const r = await judge({ rubric, input: c.input, output, expected: c.expected });
      const score = Math.min(1, Math.max(0, r.score));
      return { score, pass: score >= (opts.passAt ?? 0.7), reason: r.reason };
    },
  };
}

/** Deterministic judge for fake mode: scores 1 if every `expected` string (or expected.mustMention[]) appears in the output text, else the share found. */
export const fakeJudge: JudgeFn = async ({ output, expected }) => {
  const text = typeof output === "string" ? output : JSON.stringify(output);
  const needles = Array.isArray(expected) ? (expected as string[]) : typeof expected === "string" ? [expected] : [];
  if (!needles.length) return { score: 1, reason: "fake judge: nothing to check" };
  const found = needles.filter((n) => text.toLowerCase().includes(String(n).toLowerCase())).length;
  return { score: found / needles.length, reason: `fake judge: ${found}/${needles.length} mentioned` };
};
