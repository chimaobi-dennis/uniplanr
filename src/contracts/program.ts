import { z } from "zod";
import {
  CountryCodeSchema, CurrencyCodeSchema, DeadlineSchema, IdSchema, InstantSchema, IanaTimeZoneSchema,
  MoneySchema, ProvenanceSchema, ReviewStatusSchema, SourceRefSchema,
} from "./common";
import { DegreeLevelSchema, GradeSchema, LanguageTestSchema } from "./profile";
import { DocumentRequirementSchema } from "./document-context";

export const UniversitySchema = z.object({
  id: IdSchema,
  name: z.string(),
  /** Public URL slug (/universities/[slug]); unique. Required before publishing. */
  slug: z.string().optional(),
  /** Prefix of portal programme codes (LEGACY_PARITY M3). */
  universityCode: z.string().optional(),
  country: CountryCodeSchema,
  city: z.string().optional(),
  website: z.string().url().optional(),
  timeZone: IanaTimeZoneSchema,
  partnership: z.boolean().default(false),
  ranking: z.number().int().positive().optional(),
  status: z.enum(["active", "inactive"]).default("active"),
});
export type University = z.infer<typeof UniversitySchema>;

/** Admission periods are data; nothing hardcodes "30" or "HT_2027" (ADMIN_PLAN §2.3). */
export const AdmissionPeriodSchema = z.object({
  id: IdSchema,
  portalPeriodId: z.string(), // e.g. "30"
  portalPeriodCode: z.string(), // e.g. "HT_2027"
  label: z.string(),
  term: z.enum(["autumn", "spring"]),
  year: z.number().int(),
  status: z.enum(["upcoming", "open", "closed"]),
  opensAt: InstantSchema.optional(),
  closesAt: InstantSchema.optional(),
});
export type AdmissionPeriod = z.infer<typeof AdmissionPeriodSchema>;

/** Portal info on an edition; URLs are GENERATED from templates, never typed. */
export const PortalInfoSchema = z.object({
  system: z.literal("universityadmissions"),
  periodCode: z.string(),
  periodId: z.string(),
  programCode: z.string(),
  linkHealth: z.enum(["ok", "broken", "unchecked"]).default("unchecked"),
  linkCheckedAt: InstantSchema.optional(),
});
export type PortalInfo = z.infer<typeof PortalInfoSchema>;

// ---- Typed requirements: the heart of the eligibility engine ----

const withProvenance = { provenance: ProvenanceSchema.optional() };

export const DegreeRequirementSchema = z.object({
  minLevel: DegreeLevelSchema,
  /** Normalised field/subject keys accepted (equivalence tables are versioned data in matching). */
  acceptedFields: z.array(z.string()),
  /** Free-text original, for display. */
  text: z.string().optional(),
  mandatory: z.boolean().default(true),
  ...withProvenance,
});
export type DegreeRequirement = z.infer<typeof DegreeRequirementSchema>;

export const GradeRequirementSchema = z.object({
  minimum: GradeSchema.optional(),
  text: z.string().optional(),
  mandatory: z.boolean().default(false),
  ...withProvenance,
});

export const LanguageRequirementSchema = z.object({
  test: LanguageTestSchema,
  minOverall: z.number().optional(),
  minSubscore: z.number().optional(),
  /** e.g. "Bachelor degree taught in English", "native speaker countries". */
  exemptions: z.array(z.string()).default([]),
  /** Typed exemptions evaluated by matching; `exemptions` stays as display text. */
  exemptionRules: z.object({
    nationalities: z.array(CountryCodeSchema).default([]),
    englishMediumDegree: z.boolean().default(false),
  }).optional(),
  mandatory: z.boolean().default(true),
  ...withProvenance,
});
export type LanguageRequirement = z.infer<typeof LanguageRequirementSchema>;

export const PrerequisiteRequirementSchema = z.object({
  subject: z.string(),
  minCredits: z.number().nonnegative(), // ECTS
  mandatory: z.boolean().default(true),
  text: z.string().optional(),
  ...withProvenance,
});
export type PrerequisiteRequirement = z.infer<typeof PrerequisiteRequirementSchema>;

export const ProgramRequirementsSchema = z.object({
  degree: DegreeRequirementSchema.optional(),
  grade: GradeRequirementSchema.optional(),
  languages: z.array(LanguageRequirementSchema).default([]),
  prerequisites: z.array(PrerequisiteRequirementSchema).default([]),
  workExperienceYearsMin: z.number().nonnegative().optional(),
  workExperienceMandatory: z.boolean().optional(),
  documents: z.array(DocumentRequirementSchema).default([]),
  selectionCriteria: z.array(z.string()).default([]),
  /** Anything not representable above, shown to the student, never used for the verdict. */
  otherNotes: z.array(z.string()).default([]),
});
export type ProgramRequirements = z.infer<typeof ProgramRequirementsSchema>;

export const TuitionSchema = z.object({
  /** Non-EU/EEA applicants. */
  applicationFee: MoneySchema.optional(),
  tuitionTotal: MoneySchema.optional(),
  tuitionFirstInstalment: MoneySchema.optional(),
  euFree: z.boolean().default(true),
  provenance: ProvenanceSchema.optional(),
});
export type Tuition = z.infer<typeof TuitionSchema>;

export const EditionDeadlinesSchema = z.object({
  application: DeadlineSchema.optional(),
  documents: DeadlineSchema.optional(),
  lateApplication: DeadlineSchema.optional(),
  tuitionPayment: DeadlineSchema.optional(),
  admissionResults: DeadlineSchema.optional(),
  reply: DeadlineSchema.optional(),
  provenance: ProvenanceSchema.optional(),
});
export type EditionDeadlines = z.infer<typeof EditionDeadlinesSchema>;

export const ProgramSourceSchema = z.object({
  id: IdSchema,
  kind: z.enum(["university_page", "admissions_portal", "csv", "manual"]),
  source: SourceRefSchema,
});
export type ProgramSource = z.infer<typeof ProgramSourceSchema>;

/** Stable programme identity (slug stays the same across years). */
export const ProgramSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  universityId: IdSchema,
  name: z.string(),
  level: DegreeLevelSchema,
  field: z.string(),
  language: z.string().default("en"),
  credits: z.number().positive().optional(),
  durationMonths: z.number().int().positive().optional(),
  studyPace: z.enum(["full_time", "part_time"]).optional(),
  keywords: z.array(z.string()).default([]),
  /** Named courses/modules a document may cite; used to verify programme facts in drafts. */
  courses: z.array(z.string()).optional(),
  /** Editorial copy is AI-drafted + human-approved and NEVER used for eligibility (LEGACY_PARITY M5). */
  editorial: z.object({
    about: z.string().optional(), campus: z.string().optional(),
    studentLife: z.string().optional(), career: z.string().optional(),
  }).optional(),
  status: z.enum(["active", "discontinued"]).default("active"),
});
export type Program = z.infer<typeof ProgramSchema>;

/** One admission round of a programme. Student data points at an edition, not at the bare programme. */
export const ProgramEditionSchema = z.object({
  id: IdSchema,
  programId: IdSchema,
  programCode: z.string(),
  academicYear: z.number().int(),
  startDate: z.iso.date().optional(),
  intakeTerm: z.enum(["autumn", "spring"]),
  admissionPeriodId: IdSchema,
  /** Public lifecycle: mostly automatic. */
  status: z.enum(["expected", "open", "closed", "archived"]),
  /** Admin lifecycle. Only `published` editions are shown or matched. */
  reviewStatus: ReviewStatusSchema,
  deadlines: EditionDeadlinesSchema,
  tuition: TuitionSchema,
  requirements: ProgramRequirementsSchema,
  portal: PortalInfoSchema,
  sources: z.array(ProgramSourceSchema).default([]),
  /** SI scholarship eligibility, with the PDF as source. */
  siEligible: z.boolean().optional(),
  verifiedAt: InstantSchema.optional(),
  verifiedBy: IdSchema.optional(),
  needsVerification: z.array(z.string()).default([]),
});
export type ProgramEdition = z.infer<typeof ProgramEditionSchema>;

export const ProgramCodeHistorySchema = z.object({
  programId: IdSchema,
  editionId: IdSchema.optional(),
  code: z.string(),
  admissionPeriodId: IdSchema.optional(),
});

/** Edition joined with its programme and university: what most consumers need. */
export const ProgramEditionViewSchema = z.object({
  edition: ProgramEditionSchema,
  program: ProgramSchema,
  university: UniversitySchema,
});
export type ProgramEditionView = z.infer<typeof ProgramEditionViewSchema>;

export const ProgramSearchFiltersSchema = z.object({
  text: z.string().optional(),
  universityIds: z.array(IdSchema).optional(),
  fields: z.array(z.string()).optional(),
  level: DegreeLevelSchema.optional(),
  language: z.string().optional(),
  intakeTerm: z.enum(["autumn", "spring"]).optional(),
  academicYear: z.number().int().optional(),
  status: z.array(z.enum(["expected", "open", "closed", "archived"])).optional(),
  currency: CurrencyCodeSchema.optional(),
  city: z.string().optional(),
  /** Total tuition ceiling in minor units of `currency` (requires currency). */
  tuitionMaxMinor: z.number().int().nonnegative().optional(),
  durationMaxMonths: z.number().int().positive().optional(),
  deadlineWithinDays: z.number().int().positive().optional(),
  hasScholarship: z.boolean().optional(),
});
export type ProgramSearchFilters = z.infer<typeof ProgramSearchFiltersSchema>;
