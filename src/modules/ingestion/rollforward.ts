import { type Anomaly, detectAnomalies, diffFacts, type FieldDiff, isExpectedChange, summarizeFallback } from "./diff";
import { type AiMatchFn, type Listing, resolveMatch, type ResolvedMatch } from "./matching";
import type { Edition, ExtractedFacts, Program } from "./types";
import { TIME_SENSITIVE } from "./types";

export function cloneToDraft(prev: Edition, newId: string, newPeriod: string, academicYear: string): Edition {
  const facts = structuredClone(prev.facts);
  for (const k of TIME_SENSITIVE) {
    const f = facts[k];
    if (f && f.value != null) (facts[k] as { status: string }).status = "needs_verification";
  }
  return {
    ...structuredClone(prev),
    id: newId,
    admissionPeriod: newPeriod,
    academicYear,
    status: "expected",
    reviewStatus: "draft",
    facts,
    verifiedAt: null,
    clonedFromEditionId: prev.id,
    siEligible: null,
  };
}

export interface RunBudget {
  capUsd: number;
  spentUsd: number;
}
export interface CostModel {
  extractPerPageUsd: number;
  matchPerCallUsd: number;
  summarizePerDiffUsd: number;
}
export const DEFAULT_COST: CostModel = { extractPerPageUsd: 0.004, matchPerCallUsd: 0.001, summarizePerDiffUsd: 0.0008 };

export interface CostPreview {
  pagesToExtract: number;
  pagesSkippedUnchanged: number;
  ambiguousMatches: number;
  estimateUsd: number;
  perProgrammeUsd: number;
  withinBudget: boolean;
  capUsd: number;
}

export function previewCost(opts: {
  prevEditions: { id: string; contentHash: string | null }[];
  newHashes: Record<string, string>; // editionId -> hash of freshly fetched page
  ambiguousExpected: number;
  capUsd: number;
  cost?: CostModel;
}): CostPreview {
  const c = opts.cost ?? DEFAULT_COST;
  let changed = 0;
  let skipped = 0;
  for (const e of opts.prevEditions) {
    const h = opts.newHashes[e.id];
    if (h && e.contentHash && h === e.contentHash) skipped++;
    else changed++;
  }
  const est = changed * (c.extractPerPageUsd + c.summarizePerDiffUsd) + opts.ambiguousExpected * c.matchPerCallUsd;
  return {
    pagesToExtract: changed,
    pagesSkippedUnchanged: skipped,
    ambiguousMatches: opts.ambiguousExpected,
    estimateUsd: est,
    perProgrammeUsd: opts.prevEditions.length ? est / opts.prevEditions.length : 0,
    withinBudget: est <= opts.capUsd,
    capUsd: opts.capUsd,
  };
}

export class BudgetExceeded extends Error {
  constructor(public spent: number, public cap: number) {
    super(`Per-run budget cap exceeded: ${spent.toFixed(4)} > ${cap}`);
  }
}
export function charge(b: RunBudget, usd: number): void {
  if (b.spentUsd + usd > b.capUsd) throw new BudgetExceeded(b.spentUsd + usd, b.capUsd);
  b.spentUsd += usd;
}

export type RowKind = "matched" | "ambiguous" | "new_program" | "missing_this_year";

export interface RollForwardRow {
  kind: RowKind;
  listing?: Listing;
  programId: string | null;
  prevEditionId: string | null;
  match?: ResolvedMatch;
  diffs: FieldDiff[];
  anomalies: Anomaly[];
  summary: string;
  bulkAcceptable: boolean;
  maybeDiscontinued?: boolean;
}

export interface RollForwardInput {
  programs: Program[];
  prevEditions: Edition[]; // published editions of the previous period
  listings: Listing[]; // new period portal listing
  newFacts: Record<string, ExtractedFacts>; // by new program code
  ai?: { match?: AiMatchFn; summarize?: (diffs: FieldDiff[], anomalies: Anomaly[]) => Promise<string> };
  budget?: RunBudget;
  cost?: CostModel;
}

/** Never publishes. Produces rows for the review queue. */
export async function rollForward(inp: RollForwardInput): Promise<RollForwardRow[]> {
  const rows: RollForwardRow[] = [];
  const cost = inp.cost ?? DEFAULT_COST;
  const matched = new Set<string>();
  const prevByProgram = new Map(inp.prevEditions.map((e) => [e.programId, e]));

  for (const l of inp.listings) {
    if (inp.ai?.match && inp.budget) {
      // charge only if match will be ambiguous: cheap pre-check
    }
    const m = await resolveMatch(l, inp.programs, inp.ai?.match && inp.budget ? wrapBudget(inp.ai.match, inp.budget, cost.matchPerCallUsd) : inp.ai?.match);
    const prev = m.programId ? prevByProgram.get(m.programId) : undefined;
    if (m.verdict === "same" && m.programId) {
      matched.add(m.programId);
      rows.push(await diffRow("matched", l, m, prev, inp));
    } else if (m.verdict === "unsure") {
      if (m.programId) matched.add(m.programId); // do not flag as missing while it is in the queue
      rows.push({ kind: "ambiguous", listing: l, programId: m.programId, prevEditionId: prev?.id ?? null, match: m, diffs: [], anomalies: [], summary: "Match or create new?", bulkAcceptable: false });
    } else {
      rows.push({ kind: "new_program", listing: l, programId: null, prevEditionId: null, match: m, diffs: [], anomalies: [], summary: "New programme", bulkAcceptable: false });
    }
  }
  for (const e of inp.prevEditions) {
    if (!matched.has(e.programId)) {
      rows.push({ kind: "missing_this_year", programId: e.programId, prevEditionId: e.id, diffs: [], anomalies: [], summary: "Not listed this year (discontinued?)", bulkAcceptable: false, maybeDiscontinued: true });
    }
  }
  return rows;
}

function wrapBudget(fn: AiMatchFn, b: RunBudget, perCall: number): AiMatchFn {
  return async (i) => {
    charge(b, perCall);
    return fn(i);
  };
}

async function diffRow(kind: "matched", l: Listing, m: ResolvedMatch, prev: Edition | undefined, inp: RollForwardInput): Promise<RollForwardRow> {
  const after = inp.newFacts[l.programCode];
  if (!prev || !after) {
    return { kind, listing: l, programId: m.programId, prevEditionId: prev?.id ?? null, match: m, diffs: [], anomalies: [], summary: prev ? "No new facts yet" : "No previous edition", bulkAcceptable: false };
  }
  const diffs = diffFacts(prev.facts, after);
  const anomalies = detectAnomalies(diffs);
  const codeChanged = prev.programCode !== l.programCode;
  let summary = summarizeFallback(diffs);
  if (inp.ai?.summarize && diffs.length) {
    if (inp.budget) charge(inp.budget, (inp.cost ?? DEFAULT_COST).summarizePerDiffUsd);
    summary = await inp.ai.summarize(diffs, anomalies);
  }
  return {
    kind,
    listing: l,
    programId: m.programId,
    prevEditionId: prev.id,
    match: m,
    diffs,
    anomalies,
    summary,
    bulkAcceptable: isExpectedChange(diffs, anomalies, codeChanged, prev.facts),
  };
}

/** Rows eligible for bulk accept. Anomalies always exclude. */
export function bulkAcceptable(rows: RollForwardRow[]): RollForwardRow[] {
  return rows.filter((r) => r.kind === "matched" && r.anomalies.length === 0 && r.bulkAcceptable && r.match?.verdict === "same");
}
