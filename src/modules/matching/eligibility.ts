import * as C from "./criteria";
import { ENGINE_VERSION, TABLES_VERSION } from "./data/version";
import {
  MatchEditionSchema, MatchProfileSchema,
  type CriterionResult, type EligibilityVerdict, type MatchEdition, type MatchProfile,
  type NormalizedEdition, type NormalizedProfile, type Verdict,
} from "./types";

export interface EvalOptions { now?: Date }

/**
 * Rollup (the trust rule):
 *  - a mandatory criterion unmet and not remediable            -> not_eligible
 *  - a mandatory criterion unmet but remediable, or unverified  -> unclear
 *  - all mandatory met, some recommended unmet/unverified       -> likely
 *  - everything mandatory and recommended met                   -> eligible
 * `info` criteria (budget, documents) never change the verdict.
 */
export function rollup(criteria: CriterionResult[]): Verdict {
  let hardFail = false, mandatoryOpen = false, softOpen = false;
  for (const c of criteria) {
    if (c.severity === "info" || c.status === "met") continue;
    if (c.severity === "mandatory") {
      if (c.status === "unmet" && !c.remediable) hardFail = true; else mandatoryOpen = true;
    } else softOpen = true;
  }
  if (hardFail) return "not_eligible";
  if (mandatoryOpen) return "unclear";
  return softOpen ? "likely" : "eligible";
}

/** Hot path: inputs already validated/normalised. */
export function evaluateNormalized(p: NormalizedProfile, e: NormalizedEdition, now: number): EligibilityVerdict {
  const ctx = { now };
  const criteria: CriterionResult[] = [
    C.degreeLevel(p, e), C.field(p, e), C.grade(p, e), C.language(p, e, ctx), ...C.prerequisites(p, e),
  ];
  const w = C.workExperience(p, e); if (w) criteria.push(w);
  criteria.push(C.deadline(e, ctx), C.budget(p, e));
  const d = C.documents(p, e); if (d) criteria.push(d);
  return {
    editionId: e.id, programId: e.programId, verdict: rollup(criteria), criteria,
    blocking: criteria.filter((c) => c.severity === "mandatory" && c.status === "unmet"),
    missing: criteria.filter((c) => c.severity !== "info" ? c.status !== "met" : c.status === "unmet"),
    engineVersion: ENGINE_VERSION, tablesVersion: TABLES_VERSION, evaluatedAt: new Date(now).toISOString(),
  };
}

export function normalizeProfile(p: MatchProfile): NormalizedProfile { return MatchProfileSchema.parse(p); }
export function normalizeEdition(e: MatchEdition): NormalizedEdition { return MatchEditionSchema.parse(e); }

export function evaluateEligibility(profile: MatchProfile, edition: MatchEdition, opts: EvalOptions = {}): EligibilityVerdict {
  return evaluateNormalized(normalizeProfile(profile), normalizeEdition(edition), (opts.now ?? new Date()).getTime());
}
