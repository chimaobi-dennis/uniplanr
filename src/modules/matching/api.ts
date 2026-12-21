import type {
  EligibilityResult, Entitlements, MatchFilters, MatchResult, ProgramEditionView, ScholarshipMatchSummary, StudentProfile,
} from "@/contracts";
export interface MatchingApi {
  /** Deterministic. Never calls an LLM. */
  evaluateEligibility(profile: StudentProfile, edition: ProgramEditionView): Promise<EligibilityResult>;
  matchPrograms(profile: StudentProfile, filters?: Partial<MatchFilters>): Promise<MatchResult[]>;
  /** LLM-worded explanation (cached); never changes a verdict. */
  explainMatch(profile: StudentProfile, editionId: string): Promise<string>;
  /** Teaser (count only) vs full depends on entitlements. */
  matchScholarships(profile: StudentProfile, entitlements: Entitlements, editionId?: string): Promise<ScholarshipMatchSummary>;
}
