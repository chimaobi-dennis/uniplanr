import { normaliseName, normaliseUniversity, similarity } from "./text";
import type { Level, Program } from "./types";

export type Verdict = "same" | "different" | "unsure";

export interface Listing {
  programCode: string;
  name: string;
  university: string;
  level: Level;
  language: string;
  credits?: number | null;
}

export interface MatchEvidence {
  field: string;
  a: string;
  b: string;
  note?: string;
}

export interface MatchResult {
  verdict: Verdict;
  confidence: number; // 0..1
  method: "code" | "code_history" | "identity" | "none";
  programId: string | null;
  evidence: MatchEvidence[];
  /** Candidates considered for the AI/queue step (ambiguous only). */
  candidates: { programId: string; score: number }[];
}

export interface MatchConfig {
  sameThreshold: number; // name similarity at/above => same (given university+level+language equal)
  differentThreshold: number; // below => different
}
export const DEFAULT_MATCH_CONFIG: MatchConfig = { sameThreshold: 0.86, differentThreshold: 0.5 };

const normLang = (s: string) => s.trim().toLowerCase();

/** Track markers: "X - track Y" differ from plain X. */
function trackOf(name: string): string {
  const m = /\b(?:track|specialisation|specialization|major)\b\s*:?\s*(.+)$/i.exec(name) ?? /\s-\s(.+)$/.exec(name);
  return m ? normaliseName(m[1]) : "";
}

export function matchListingToProgram(
  l: Listing,
  programs: Program[],
  cfg: MatchConfig = DEFAULT_MATCH_CONFIG,
): MatchResult {
  // 1. exact by current or historic code
  for (const p of programs) {
    const hit = p.codeHistory.find((h) => h.code === l.programCode);
    if (hit) {
      return {
        verdict: "same",
        confidence: 1,
        method: "code_history",
        programId: p.id,
        evidence: [{ field: "programCode", a: l.programCode, b: hit.code, note: `code held in ${hit.admissionPeriod}` }],
        candidates: [],
      };
    }
  }

  // 2. identity: university + level + language gate, then name similarity
  const lu = normaliseUniversity(l.university);
  const ln = normaliseName(l.name);
  const lt = trackOf(l.name);
  const scored = programs
    .filter((p) => normaliseUniversity(p.university) === lu && p.level === l.level && normLang(p.language) === normLang(l.language))
    .map((p) => ({ p, score: similarity(ln, normaliseName(p.name)), trackDiff: trackOf(p.name) !== lt }))
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top || top.score < cfg.differentThreshold) {
    return { verdict: "different", confidence: top ? 1 - top.score : 0.9, method: "none", programId: null, evidence: [], candidates: [] };
  }
  const second = scored[1];
  const evidence: MatchEvidence[] = [
    { field: "university", a: l.university, b: top.p.university },
    { field: "name", a: l.name, b: top.p.name, note: `similarity ${top.score.toFixed(2)}` },
    { field: "level", a: l.level, b: top.p.level },
    { field: "language", a: l.language, b: top.p.language },
  ];
  const ambiguousWithSecond = second && top.score - second.score < 0.08 && second.score >= cfg.sameThreshold - 0.1;
  if (top.score >= cfg.sameThreshold && !top.trackDiff && !ambiguousWithSecond) {
    return {
      verdict: "same",
      confidence: Math.min(0.99, top.score),
      method: "identity",
      programId: top.p.id,
      evidence,
      candidates: [],
    };
  }
  if (top.trackDiff && top.score >= cfg.sameThreshold) evidence.push({ field: "track", a: lt || "(none)", b: trackOf(top.p.name) || "(none)", note: "track differs" });
  return {
    verdict: "unsure",
    confidence: top.score,
    method: "identity",
    programId: top.p.id,
    evidence,
    candidates: scored.slice(0, 3).map((s) => ({ programId: s.p.id, score: s.score })),
  };
}

/** Optional AI step (ingest.match) for unsure only. It never overrides deterministic `same`/`different`. */
export type AiMatchFn = (input: { listing: Listing; candidate: Program }) => Promise<{
  verdict: Verdict;
  confidence: number;
  reasons: string[];
  evidence: { field: string; quote: string }[];
}>;

export const AI_APPLY_THRESHOLD = 0.9;

export interface ResolvedMatch extends MatchResult {
  aiUsed: boolean;
  /** `same` from AI is only pre-selected, never auto-applied. */
  preselected: boolean;
  reasons: string[];
}

export async function resolveMatch(
  l: Listing,
  programs: Program[],
  ai?: AiMatchFn,
  cfg: MatchConfig = DEFAULT_MATCH_CONFIG,
): Promise<ResolvedMatch> {
  const m = matchListingToProgram(l, programs, cfg);
  if (m.verdict !== "unsure" || !ai || !m.programId) return { ...m, aiUsed: false, preselected: m.verdict === "same", reasons: [] };
  const candidate = programs.find((p) => p.id === m.programId)!;
  const r = await ai({ listing: l, candidate });
  const evidence = [...m.evidence, ...r.evidence.map((e) => ({ field: e.field, a: e.quote, b: "" }))];
  if (r.verdict === "same" && r.confidence >= AI_APPLY_THRESHOLD) {
    return { ...m, verdict: "unsure", confidence: r.confidence, evidence, aiUsed: true, preselected: true, reasons: r.reasons };
  }
  if (r.verdict === "different" && r.confidence >= AI_APPLY_THRESHOLD) {
    return { ...m, verdict: "different", programId: null, confidence: r.confidence, evidence, aiUsed: true, preselected: false, reasons: r.reasons };
  }
  return { ...m, evidence, aiUsed: true, preselected: false, reasons: r.reasons };
}
