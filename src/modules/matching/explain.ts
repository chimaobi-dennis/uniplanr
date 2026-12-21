import { describeCriterion } from "./describe";
import { evaluateNormalized, normalizeEdition, normalizeProfile } from "./eligibility";
import { fit } from "./match";
import { TABLES_VERSION, ENGINE_VERSION } from "./data/version";
import type { EligibilityVerdict, ExplainFacts, ExplainFn, MatchEdition, MatchProfile, NormalizedEdition, NormalizedProfile } from "./types";

/** FNV-1a 32-bit over a canonical string; cache key only, not security. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
export const profileFingerprint = (p: NormalizedProfile): string => hash(canon(p));

export function buildFacts(p: NormalizedProfile, e: NormalizedEdition, v: EligibilityVerdict): ExplainFacts {
  return {
    profileFingerprint: profileFingerprint(p), editionId: e.id, programName: e.programName, verdict: v.verdict,
    met: v.criteria.filter((c) => c.status === "met" && c.severity !== "info").map((c) => c.key),
    unmet: v.criteria.filter((c) => c.status === "unmet" && c.severity !== "info").map((c) => ({ key: c.key, reason: c.reason, remediable: c.remediable })),
    unverified: v.criteria.filter((c) => c.status === "unverified" && c.severity !== "info").map((c) => ({ key: c.key, reason: c.reason })),
    fitReasons: fit(p, e).reasons,
  };
}

export function deterministicExplanation(f: ExplainFacts, v: EligibilityVerdict): string {
  const head = {
    eligible: `You meet every requirement we could check for ${f.programName}.`,
    likely: `You meet the mandatory requirements for ${f.programName}, but some recommended points are open.`,
    unclear: `We cannot confirm eligibility for ${f.programName} yet.`,
    not_eligible: `You do not currently meet a mandatory requirement for ${f.programName}.`,
  }[f.verdict];
  const lines = v.missing.map((c) => `- ${describeCriterion(c)}`);
  return [head, ...lines, "Always confirm the requirements on the official page; Uniplanr does not submit applications."].join("\n");
}

const OVERCLAIM = /\b(guarantee[sd]?|will be admitted|you(?:'re| are) (?:fully |definitely |certainly )?eligible)\b/i;
const UNDERCLAIM = /\b(not eligible|ineligible|do not qualify)\b/i;
/** The LLM may phrase the engine's facts, never contradict them. */
export function guardExplanation(text: string, verdict: ExplainFacts["verdict"]): boolean {
  if (!text || text.length > 1200) return false;
  if (verdict !== "eligible" && OVERCLAIM.test(text)) return false;
  if (verdict === "eligible" && UNDERCLAIM.test(text)) return false;
  return true;
}

export interface ExplanationCache { get(k: string): Promise<string | undefined>; set(k: string, v: string): Promise<void> }
export const createMemoryCache = (): ExplanationCache => {
  const m = new Map<string, string>();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } };
};

export interface Explanation { verdict: EligibilityVerdict["verdict"]; text: string; source: "cache" | "llm" | "deterministic"; facts: ExplainFacts }

export async function explainMatch(
  profile: MatchProfile, edition: MatchEdition,
  deps: { explain?: ExplainFn; cache?: ExplanationCache; now?: Date } = {},
): Promise<Explanation> {
  const p = normalizeProfile(profile), e = normalizeEdition(edition);
  const v = evaluateNormalized(p, e, (deps.now ?? new Date()).getTime());
  const facts = buildFacts(p, e, v);
  const base = (text: string, source: Explanation["source"]): Explanation => ({ verdict: v.verdict, text, source, facts });
  if (!deps.explain) return base(deterministicExplanation(facts, v), "deterministic");
  const key = hash(canon({ f: facts, t: TABLES_VERSION, v: ENGINE_VERSION }));
  const hit = await deps.cache?.get(key);
  if (hit !== undefined) return base(hit, "cache");
  try {
    const text = await deps.explain(facts);
    if (guardExplanation(text, v.verdict)) { await deps.cache?.set(key, text); return base(text, "llm"); }
  } catch { /* budget exhausted, provider down: degrade gracefully */ }
  return base(deterministicExplanation(facts, v), "deterministic");
}
