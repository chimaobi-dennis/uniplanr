import { annualCost } from "./criteria";
import { evaluateNormalized, normalizeProfile } from "./eligibility";
import { bestRelation, relationScore } from "./data/fields";
import { ms } from "./dates";
import type { MatchFilters, MatchItem, MatchEdition, MatchProfile, NormalizedEdition, NormalizedProfile } from "./types";

const W = { field: 0.4, interest: 0.25, cost: 0.2, intake: 0.15 };
const norm = (s: string) => s.toLowerCase().trim();

export function fit(p: NormalizedProfile, e: NormalizedEdition): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  const targets = e.fieldKeys?.length ? e.fieldKeys : e.requirements.acceptedFields?.fields ?? [];
  const rel = targets.length ? bestRelation(p.degree.fieldKey, targets) : "none";
  const fieldFit = relationScore[rel];
  if (rel !== "none") reasons.push(`field:${rel}`);

  const words = new Set([...p.interests, ...p.careerGoals].map(norm).filter(Boolean));
  const kws = new Set((e.keywords ?? []).map(norm));
  const hits = [...words].filter((w) => kws.has(w));
  hits.sort().forEach((h) => reasons.push(`interest:${h}`));
  const interestFit = words.size ? Math.min(1, hits.length / Math.min(3, words.size)) : 0.5;

  const cost = annualCost(p, e);
  let costFit = 0.5;
  if (cost === 0) { costFit = 1; reasons.push("cost:free"); }
  else if (p.budgetSekPerYear !== undefined && cost !== null) {
    if (cost <= p.budgetSekPerYear) { costFit = 1; reasons.push("cost:within_budget"); }
    else costFit = Math.max(0, 1 - (cost - p.budgetSekPerYear) / p.budgetSekPerYear);
  }

  let intakeFit = 0.5;
  if (p.targetIntake && e.intake) { intakeFit = p.targetIntake === e.intake ? 1 : 0; if (intakeFit) reasons.push(`intake:${e.intake}`); }

  const score = 100 * (W.field * fieldFit + W.interest * interestFit + W.cost * costFit + W.intake * intakeFit);
  return { score: Math.round(score * 10) / 10, reasons };
}

const TIER_ORDER = { eligible: 0, likely: 1, close: 2, not_eligible: 3 } as const;

/** Pure, deterministic. `editions` must already be validated (see sources); profile is validated once. */
export function matchEditions(
  profileIn: MatchProfile | NormalizedProfile, editions: readonly (MatchEdition | NormalizedEdition)[],
  filters: MatchFilters = {}, now: Date = new Date(),
): MatchItem[] {
  const p = normalizeProfile(profileIn as MatchProfile);
  const t = now.getTime();
  const out: MatchItem[] = [];
  for (const raw of editions) {
    const e = raw as NormalizedEdition;
    if (filters.universityIds && !filters.universityIds.includes(e.universityId)) continue;
    if (filters.intake && e.intake !== filters.intake) continue;
    const closed = e.status === "closed" || e.status === "archived";
    if (closed && !filters.includeClosed) continue;
    const v = evaluateNormalized(p, e, t);
    if (v.verdict === "not_eligible" && !filters.includeNotEligible) continue;
    const { score, reasons } = fit(p, e);
    out.push({
      edition: { id: e.id, programId: e.programId, programName: e.programName, universityId: e.universityId, intake: e.intake },
      eligibility: v, tier: v.verdict === "unclear" ? "close" : v.verdict,
      score, fitReasons: reasons, missing: v.missing,
    });
  }
  const dl = new Map(editions.map((e) => [e.id, (e.deadline ? ms(e.deadline.instant) : Infinity)]));
  out.sort((a, b) =>
    TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || b.score - a.score ||
    (dl.get(a.edition.id)! - dl.get(b.edition.id)!) || (a.edition.id < b.edition.id ? -1 : 1));
  return filters.limit ? out.slice(0, filters.limit) : out;
}
