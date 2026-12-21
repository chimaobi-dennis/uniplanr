import { z } from "zod";
import { IdSchema, InstantSchema } from "./common";
import { EligibilityResultSchema } from "./eligibility";
import { ProgramSearchFiltersSchema } from "./program";
import { ScholarshipEligibilityResultSchema } from "./scholarship";

export const FitReasonSchema = z.object({
  kind: z.enum(["field", "interest", "career", "location", "budget", "language", "other"]),
  text: z.string(),
});
export type FitReason = z.infer<typeof FitReasonSchema>;

export const MatchResultSchema = z.object({
  programEditionId: IdSchema,
  eligibility: EligibilityResultSchema,
  /** Ranking among eligible programmes by fit; not a percentage (no false precision). */
  rank: z.number().int().positive(),
  fitReasons: z.array(FitReasonSchema),
  /** Short LLM explanation (cached); optional, never changes the verdict. */
  explanation: z.string().optional(),
  /** Criteria the student could fix to become eligible ("close" matches). */
  whatIsMissing: z.array(z.string()).default([]),
  computedAt: InstantSchema,
});
export type MatchResult = z.infer<typeof MatchResultSchema>;

export const MatchFiltersSchema = ProgramSearchFiltersSchema.extend({
  includeClose: z.boolean().default(true),
  limit: z.number().int().min(1).max(100).default(20),
});
export type MatchFilters = z.infer<typeof MatchFiltersSchema>;

/** Scholarship matching is entitlement-aware: free users get the honest count only. */
export const ScholarshipMatchSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  full: z.array(ScholarshipEligibilityResultSchema).nullable(), // null = teaser
});
export type ScholarshipMatchSummary = z.infer<typeof ScholarshipMatchSummarySchema>;
