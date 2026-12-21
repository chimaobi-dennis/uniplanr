// TODO(contracts): reconcile with src/contracts (profile, program, eligibility, scholarship) once ws-0/foundations lands.
// Shapes mirror WS-D `ExtractedProgram.requirements` (degreeLevel, acceptedFields, minGrade, languageTests,
// prerequisiteCredits, documents, selectionCriteria, workExperience, tuition, deadlines).
import { z } from "zod";

export const DegreeLevel = z.enum(["upper_secondary", "bachelor", "master", "phd"]);
export type DegreeLevel = z.infer<typeof DegreeLevel>;

export const GradeScaleId = z.enum([
  "pct_100", "gpa_4", "cgpa_5_ng", "cgpa_10_in", "de_1_5", "uk_class", "se_af",
]);
export type GradeScaleId = z.infer<typeof GradeScaleId>;

export const LanguageTest = z.enum(["IELTS", "TOEFL", "PTE", "Duolingo", "Cambridge", "SwedishB6"]);
export type LanguageTest = z.infer<typeof LanguageTest>;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const IsoInstant = z.iso.datetime({ offset: true });
const Country = z.string().length(2).toUpperCase();

/* ------------------------------ student profile ----------------------------- */

export const MatchProfileSchema = z.object({
  nationality: Country,
  degree: z.object({
    level: DegreeLevel,
    status: z.enum(["completed", "in_progress"]),
    fieldKey: z.string(),
    expectedCompletion: IsoDate.optional(),
    institutionCountry: Country.optional(),
    englishMedium: z.boolean().optional(),
  }),
  /** Absent = student has not told us (verdicts become `unverified`, never guessed). */
  grade: z.object({ value: z.number(), scale: GradeScaleId }).optional(),
  languageTests: z.array(z.object({
    test: LanguageTest,
    overall: z.number(),
    subscoreMin: z.number().optional(),
    takenOn: IsoDate.optional(),
  })).default([]),
  plannedTests: z.array(z.object({ test: LanguageTest, plannedOn: IsoDate })).default([]),
  /** undefined = unknown; [] = provided and empty. */
  completedCredits: z.array(z.object({ area: z.string(), credits: z.number() })).optional(),
  workExperienceMonths: z.number().optional(),
  /** Upper bound when only a band is known (e.g. "2-3 years"): lower bound in workExperienceMonths. */
  workExperienceMonthsMax: z.number().optional(),
  budgetSekPerYear: z.number().optional(),
  interests: z.array(z.string()).default([]),
  careerGoals: z.array(z.string()).default([]),
  targetIntake: z.string().optional(),
  documentsReady: z.array(z.string()).optional(),
});
export type MatchProfile = z.input<typeof MatchProfileSchema>;
export type NormalizedProfile = z.output<typeof MatchProfileSchema>;

/* ------------------------------ programme edition --------------------------- */

export const EditionRequirementsSchema = z.object({
  degreeLevel: DegreeLevel,
  acceptedFields: z.object({ fields: z.array(z.string()), acceptRelated: z.boolean().default(false) }).optional(),
  minGrade: z.object({ value: z.number(), scale: GradeScaleId, mandatory: z.boolean().default(false) }).optional(),
  language: z.object({
    tests: z.array(z.object({ test: LanguageTest, minOverall: z.number(), minSubscore: z.number().optional() })),
    exemptNationalities: z.array(Country).default([]),
    exemptDegreeCountries: z.array(Country).default([]),
    exemptEnglishMediumDegree: z.boolean().default(false),
    maxTestAgeMonths: z.number().default(24),
    /** Free-text exemptions we cannot interpret: an unmet result becomes unverified, never unmet. */
    exemptionNotes: z.array(z.string()).default([]),
  }).optional(),
  prerequisiteCredits: z.array(z.object({
    area: z.string(), credits: z.number(), mandatory: z.boolean().default(true),
  })).optional(),
  documents: z.array(z.string()).optional(),
  workExperienceMonths: z.object({ min: z.number(), mandatory: z.boolean().default(false) }).optional(),
  selectionCriteria: z.array(z.string()).optional(),
  /** Sections the extraction flagged `unknown`/`needs_verification`: always unverified, never guessed. */
  unknown: z.array(z.enum([
    "acceptedFields", "minGrade", "language", "prerequisiteCredits", "workExperience", "documents",
  ])).default([]),
});

export const MatchEditionSchema = z.object({
  id: z.string(),
  programId: z.string(),
  programName: z.string(),
  universityId: z.string(),
  universityName: z.string().optional(),
  status: z.enum(["expected", "open", "closed", "archived"]).default("open"),
  /** Subject keys the programme teaches (used for field fit). */
  fieldKeys: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  intake: z.string().optional(), // e.g. "2027-autumn"
  startDate: IsoDate.optional(),
  /** Missing = unverified deadline criterion (never assumed open). */
  deadline: z.object({ instant: IsoInstant, ianaTimeZone: z.string() }).optional(),
  /** Proof of language/degree may be due later than the application deadline. */
  documentsDeadline: z.object({ instant: IsoInstant, ianaTimeZone: z.string() }).optional(),
  tuition: z.object({
    annualSek: z.number().optional(),
    totalSek: z.number().optional(),
    euEeaExempt: z.boolean().default(true),
  }).optional(),
  requirements: EditionRequirementsSchema,
});
export type MatchEdition = z.input<typeof MatchEditionSchema>;
export type NormalizedEdition = z.output<typeof MatchEditionSchema>;

/* ------------------------------ eligibility output -------------------------- */

export type CriterionStatus = "met" | "unmet" | "unverified";
export type Severity = "mandatory" | "recommended" | "info";
export type Verdict = "eligible" | "likely" | "unclear" | "not_eligible";

export type CriterionKey =
  | "degree_level" | "nationality" | "field" | "grade" | "language" | "work_experience" | "deadline" | "budget" | "documents"
  | `prerequisite:${string}` | `requirement_unknown:${string}`;

export type ReasonCode =
  | "ok" | "ok_exempt" | "ok_not_required"
  | "profile_missing" | "requirement_unknown"
  | "below_minimum" | "level_too_low" | "degree_in_progress" | "field_not_accepted" | "nationality_not_eligible" | "field_related_only"
  | "test_below_minimum" | "test_expired" | "no_test" | "test_planned" | "can_obtain_before_deadline" | "too_late_to_obtain"
  | "conversion_unverified" | "scale_mismatch_unverified"
  | "exemption_unconfirmed" | "deadline_passed" | "edition_not_open" | "over_budget" | "missing_documents";

export type Detail = Record<string, string | number | boolean | null>;

export interface CriterionResult {
  key: CriterionKey;
  severity: Severity;
  status: CriterionStatus;
  reason: ReasonCode;
  /** Unmet but the student can still fix it before the deadline (language test, finishing the degree). */
  remediable: boolean;
  detail: Detail;
  /** Version of the equivalence data used, when a conversion was involved. */
  tablesVersion?: string;
}

export interface EligibilityVerdict {
  editionId: string;
  programId: string;
  verdict: Verdict;
  criteria: CriterionResult[];
  /** Mandatory criteria that are unmet. */
  blocking: CriterionResult[];
  /** Everything not `met` and not `info`, for "what is missing". */
  missing: CriterionResult[];
  engineVersion: string;
  tablesVersion: string;
  evaluatedAt: string;
}

/* ------------------------------ scholarships -------------------------------- */

export const ScholarshipEditionSchema = z.object({
  id: z.string(),
  scholarshipId: z.string(),
  name: z.string(),
  status: z.enum(["draft", "published", "expired"]).default("published"),
  deadline: z.object({ instant: IsoInstant, ianaTimeZone: z.string() }),
  applicationMode: z.enum(["separate_application", "automatic_with_admission", "nomination_by_university", "unknown"]).default("unknown"),
  criteria: z.object({
    nationalities: z.object({ allow: z.array(Country).optional(), deny: z.array(Country).optional() }).optional(),
    degreeLevels: z.array(DegreeLevel).optional(),
    fields: z.array(z.string()).optional(),
    minGrade: z.object({ value: z.number(), scale: GradeScaleId }).optional(),
    language: EditionRequirementsSchema.shape.language,
    workExperienceMonths: z.number().optional(),
    unknown: z.array(z.enum(["nationalities", "degreeLevels", "fields", "minGrade", "language", "workExperience"])).default([]),
  }),
  links: z.array(z.object({
    programEditionId: z.string(),
    status: z.enum(["draft", "published", "rejected"]),
    source: z.string(),
  })).default([]),
});
export type ScholarshipEdition = z.input<typeof ScholarshipEditionSchema>;
export type NormalizedScholarship = z.output<typeof ScholarshipEditionSchema>;

export interface ScholarshipMatch {
  scholarshipId: string;
  scholarshipEditionId: string;
  name: string;
  verdict: Verdict;
  criteria: CriterionResult[];
  /** Programme editions (already matched for this student) that this scholarship has a published link to. */
  programEditionIds: string[];
  deadlineInstant: string;
}
export type ScholarshipResult =
  | { kind: "teaser"; count: number }
  | { kind: "full"; count: number; items: ScholarshipMatch[] };

/* ------------------------------ matching ------------------------------------ */

export interface MatchFilters {
  /** Keep only editions with these programme/university ids, intakes etc. */
  universityIds?: string[];
  intake?: string;
  includeNotEligible?: boolean;
  includeClosed?: boolean;
  limit?: number;
}

export interface MatchItem {
  edition: Pick<NormalizedEdition, "id" | "programId" | "programName" | "universityId" | "intake">;
  eligibility: EligibilityVerdict;
  tier: "eligible" | "likely" | "close" | "not_eligible";
  score: number;
  fitReasons: string[];
  missing: CriterionResult[];
}

/** Facts the optional LLM layer may phrase; it can never change the verdict. */
export interface ExplainFacts {
  profileFingerprint: string;
  editionId: string;
  programName: string;
  verdict: Verdict;
  met: CriterionKey[];
  unmet: { key: CriterionKey; reason: ReasonCode; remediable: boolean }[];
  unverified: { key: CriterionKey; reason: ReasonCode }[];
  fitReasons: string[];
}
/** Injected by the composition layer (wraps `ai.run('match.explain')` + `billing.checkBudget`). */
export type ExplainFn = (facts: ExplainFacts) => Promise<string>;
