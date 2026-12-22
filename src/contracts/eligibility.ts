import { z } from "zod";
import { IdSchema, InstantSchema, SourceRefSchema } from "./common";

/** Deterministic verdict. The LLM never overrides it. */
export const EligibilityVerdictSchema = z.enum(["eligible", "likely", "unclear", "not_eligible"]);
export type EligibilityVerdict = z.infer<typeof EligibilityVerdictSchema>;

export const CriterionKindSchema = z.enum([
  "degree_level", "degree_field", "grade", "language", "prerequisite_credits", "work_experience",
  "nationality", "deadline", "budget", "documents", "other",
]);
export type CriterionKind = z.infer<typeof CriterionKindSchema>;

export const CriterionStatusSchema = z.enum([
  "met",
  "unmet",
  "unverified", // student data missing or requirement unverified
  "not_applicable",
]);
export type CriterionStatus = z.infer<typeof CriterionStatusSchema>;

/** Per-criterion result with the exact reason: powers "honest reasons" in match cards. */
export const CriterionResultSchema = z.object({
  criterionId: z.string(),
  kind: CriterionKindSchema,
  status: CriterionStatusSchema,
  /** Hard constraints can never be softened to `likely` (T2: 0 false "eligible"). */
  hard: z.boolean(),
  expected: z.string().optional(),
  actual: z.string().optional(),
  reason: z.string(),
  /** Profile field the student could provide to resolve an `unverified` result. */
  missingProfileField: z.string().optional(),
  /** Machine-readable reason (stable codes owned by matching) and whether the student can fix it. */
  reasonCode: z.string().optional(),
  remediable: z.boolean().optional(),
  /** Version of the equivalence tables used. */
  tablesVersion: z.string().optional(),
  evidence: SourceRefSchema.optional(),
});
export type CriterionResult = z.infer<typeof CriterionResultSchema>;

export const EligibilityResultSchema = z.object({
  programEditionId: IdSchema,
  profileVersion: z.number().int(),
  verdict: EligibilityVerdictSchema,
  criteria: z.array(CriterionResultSchema),
  engineVersion: z.string(),
  computedAt: InstantSchema,
});
export type EligibilityResult = z.infer<typeof EligibilityResultSchema>;
