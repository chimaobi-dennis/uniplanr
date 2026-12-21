// Public API of the matching module. Other modules import only from here.
export { evaluateEligibility, rollup } from "./eligibility";
export { matchEditions } from "./match";
export { matchScholarshipsPure, toScholarshipResult } from "./scholarships";
export { explainMatch, createMemoryCache, guardExplanation, deterministicExplanation } from "./explain";
export { describeCriterion } from "./describe";
export { createMatchingService } from "./service";
export type { MatchingService, MatchingDeps, EditionSource, ScholarshipSource, ScholarshipLevel } from "./service";
export { createFakeMatching, FIXTURE_EDITIONS, FIXTURE_SCHOLARSHIPS, FIXTURE_PROFILE } from "./engine-fixtures";
export { TABLES_VERSION, ENGINE_VERSION } from "./data/version";
export * from "./types";
