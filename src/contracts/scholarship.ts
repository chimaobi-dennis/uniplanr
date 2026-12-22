import { z } from "zod";
import {
  CountryCodeSchema, DeadlineSchema, IdSchema, InstantSchema, MoneySchema, ProvenanceSchema, ReviewStatusSchema, SourceRefSchema,
} from "./common";
import { DegreeLevelSchema, GradeSchema, LanguageTestSchema } from "./profile";
import { DocumentRequirementSchema } from "./document-context";
import { CriterionResultSchema, EligibilityVerdictSchema } from "./eligibility";

export const ScholarshipSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  name: z.string(),
  funder: z.string(),
  kind: z.enum(["si", "university", "external"]),
  universityId: IdSchema.optional(),
  ownerId: IdSchema.optional(),
  /** Verbatim funder mission/values; context for essays. */
  funderMission: z.string().optional(),
});
export type Scholarship = z.infer<typeof ScholarshipSchema>;

/** Typed student-criteria eligibility, evaluated by matching. Each rule carries a source quote. */
export const ScholarshipEligibilityRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("nationality"), include: z.array(CountryCodeSchema).default([]), exclude: z.array(CountryCodeSchema).default([]), provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("degree_level"), levels: z.array(DegreeLevelSchema), provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("min_grade"), minimum: GradeSchema, provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("language"), test: LanguageTestSchema, minOverall: z.number(), provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("work_experience"), minYears: z.number().nonnegative(), provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("age"), maxAge: z.number().int().optional(), minAge: z.number().int().optional(), provenance: ProvenanceSchema.optional() }),
  z.object({ kind: z.literal("programme_list"), note: z.string().optional(), provenance: ProvenanceSchema.optional() }), // see links
  z.object({ kind: z.literal("other"), text: z.string(), provenance: ProvenanceSchema.optional() }),
]);
export type ScholarshipEligibilityRule = z.infer<typeof ScholarshipEligibilityRuleSchema>;

const unknownable = <T extends z.ZodType>(t: T) => t.optional();

/** ADMIN_PLAN §2.3b. Fields not read confidently are absent + listed in `unknownFields`, never guessed. */
export const ScholarshipRequirementsSchema = z.object({
  applicationMode: z.enum(["separate_application", "automatic_with_admission", "nomination_by_university", "unknown"]),
  applyUrl: unknownable(z.string().url()),
  needsAccount: z.boolean().optional(),
  eligibility: z.array(ScholarshipEligibilityRuleSchema).default([]),
  documents: z.array(DocumentRequirementSchema).default([]),
  essayPrompts: z.array(z.object({
    id: z.string(),
    /** Verbatim question text. */
    prompt: z.string(),
    wordLimit: z.number().int().positive().optional(),
    evaluationEmphasis: z.string().optional(),
    source: SourceRefSchema.optional(),
  })).default([]),
  references: z.object({
    count: z.number().int().nonnegative(),
    whoMayWrite: z.string().optional(),
    submission: z.string().optional(),
  }).optional(),
  selectionCriteria: z.array(z.object({ criterion: z.string(), weight: z.number().optional() })).default([]),
  deadlines: z.object({
    submission: DeadlineSchema.optional(),
    /** e.g. "after receiving admission". */
    relationToAdmission: z.enum(["fixed_date", "after_admission_offer", "with_admission_application", "unknown"]).default("unknown"),
    notification: DeadlineSchema.optional(),
    acceptance: DeadlineSchema.optional(),
  }),
  award: z.object({
    coverage: z.array(z.enum(["tuition", "living", "travel", "insurance", "other"])).default([]),
    amount: MoneySchema.optional(),
    durationMonths: z.number().int().positive().optional(),
    conditions: z.array(z.string()).default([]),
    obligations: z.array(z.string()).default([]),
  }).optional(),
  renewal: z.object({ text: z.string() }).optional(),
  unknownFields: z.array(z.string()).default([]),
});
export type ScholarshipRequirements = z.infer<typeof ScholarshipRequirementsSchema>;

export const ScholarshipEditionSchema = z.object({
  id: IdSchema,
  scholarshipId: IdSchema,
  cycle: z.number().int(), // year
  amountText: z.string().optional(),
  requirements: ScholarshipRequirementsSchema,
  sources: z.array(SourceRefSchema).default([]),
  reviewStatus: ReviewStatusSchema,
  needsVerification: z.array(z.string()).default([]),
  lastVerified: InstantSchema.optional(),
});
export type ScholarshipEdition = z.infer<typeof ScholarshipEditionSchema>;

export const ScholarshipScopeSchema = z.enum(["list", "university", "all", "criteria"]);
export const ScholarshipProgramLinkSchema = z.object({
  scholarshipEditionId: IdSchema,
  programEditionId: IdSchema,
  scope: ScholarshipScopeSchema,
  source: SourceRefSchema,
});
export type ScholarshipProgramLink = z.infer<typeof ScholarshipProgramLinkSchema>;

export const ScholarshipEligibilityResultSchema = z.object({
  scholarshipEditionId: IdSchema,
  programEditionId: IdSchema.optional(),
  verdict: EligibilityVerdictSchema,
  criteria: z.array(CriterionResultSchema),
});
export type ScholarshipEligibilityResult = z.infer<typeof ScholarshipEligibilityResultSchema>;
