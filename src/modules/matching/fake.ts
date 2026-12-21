import type { EligibilityResult, MatchResult, ProgramEditionView, StudentProfile } from "@/contracts";
import type { MatchingApi } from "./api";
import { createCatalogFake } from "../catalog";

const ORDER = ["secondary", "bachelor", "master", "phd", "other"];

/** Toy rules just to exercise consumers: degree level + accepted field. The real engine is WS-E's. */
function evaluate(profile: StudentProfile, v: ProgramEditionView): EligibilityResult {
  const req = v.edition.requirements.degree;
  const have = profile.academic.highestDegree;
  const levelOk = !!have && !!req && ORDER.indexOf(have.level) >= ORDER.indexOf(req.minLevel);
  const fieldOk = !!have?.field && !!req && req.acceptedFields.includes(have.field);
  const criteria = [
    { criterionId: "degree_level", kind: "degree_level" as const, status: levelOk ? "met" as const : have ? "unmet" as const : "unverified" as const, hard: true, reason: levelOk ? "Degree level meets the minimum." : "Degree level below the minimum or unknown." },
    { criterionId: "degree_field", kind: "degree_field" as const, status: fieldOk ? "met" as const : have?.field ? "unmet" as const : "unverified" as const, hard: true, reason: fieldOk ? "Field is accepted." : "Field not in the accepted list." },
  ];
  const verdict = criteria.some((c) => c.status === "unmet") ? "not_eligible" : criteria.every((c) => c.status === "met") ? "eligible" : "unclear";
  return { programEditionId: v.edition.id, profileVersion: profile.version, verdict, criteria, engineVersion: "fake-1", computedAt: new Date().toISOString() };
}

export function createMatchingFake(catalog = createCatalogFake()): MatchingApi {
  return {
    async evaluateEligibility(profile, edition) { return evaluate(profile, edition); },
    async matchPrograms(profile, filters) {
      const { items } = await catalog.searchEditions(filters ?? {});
      return items.map((v) => evaluate(profile, v)).filter((e) => e.verdict !== "not_eligible" || filters?.includeClose === false ? e.verdict !== "not_eligible" : true)
        .map((eligibility, i): MatchResult => ({ programEditionId: eligibility.programEditionId, eligibility, rank: i + 1, fitReasons: [{ kind: "field", text: "Fits your field (fake)." }], whatIsMissing: eligibility.criteria.filter((c) => c.status !== "met").map((c) => c.reason), computedAt: new Date().toISOString() }));
    },
    async explainMatch(_p, editionId) { return `Fake explanation for ${editionId}.`; },
    async matchScholarships(_p, ent) {
      const count = 2;
      return { count, full: ent.features.scholarshipMatching ? [{ scholarshipEditionId: "sch_ed_1", verdict: "likely", criteria: [] }, { scholarshipEditionId: "sch_ed_2", verdict: "unclear", criteria: [] }] : null };
    },
  };
}
