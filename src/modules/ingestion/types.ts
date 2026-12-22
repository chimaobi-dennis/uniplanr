// TODO(contracts): reconcile with src/contracts/ingestion when ws-0/foundations lands.
import { z } from "zod";

export const SourceKind = z.enum([
  "admissions_portal",
  "university_page",
  "si_pdf",
  "scholarship_source",
  "manual_upload",
]);
export type SourceKind = z.infer<typeof SourceKind>;

export const Level = z.enum(["bachelor", "master", "phd", "other"]);
export type Level = z.infer<typeof Level>;

/** One row of the portal listing (identity + application data). */
export const RawProgram = z.object({
  /** Empty when the portal has not assigned a code yet (codes are per round). */
  programCode: z.string(),
  name: z.string().min(1),
  university: z.string(),
  level: Level,
  levelText: z.string(),
  language: z.string(),
  credits: z.number().nullable(),
  durationYears: z.number().nullable(),
  city: z.string(),
  pace: z.string(),
  subjectAreas: z.array(z.string()),
  teachingForm: z.string(),
  periodLabel: z.string(), // e.g. "Autumn 2026 Period 1"
  startDate: z.string(), // e.g. "31 Aug"
  applicationWindow: z.string(), // e.g. "16 Oct - 15 Jan"
  firstTuitionSek: z.number().nullable(),
  totalTuitionSek: z.number().nullable(),
  universityUrl: z.string(),
  portalSelectionId: z.string(), // e.g. MASTERHT26-LTU-97396 (add-to-basket id)
  /** ISO date of the application deadline, when the source states one (CSV / JSON and university pages). */
  applicationDeadline: z.string().optional(),
  /** Fields of study, when the source states them. */
  fields: z.array(z.string()).optional(),
  /** Currency of the tuition figures (SEK on the portal). */
  currency: z.string().optional(),
});
export type RawProgram = z.infer<typeof RawProgram>;

export const FieldStatus = z.enum(["extracted", "unknown", "needs_verification", "edited"]);
export type FieldStatus = z.infer<typeof FieldStatus>;

/** A fact with provenance. `unknown` is never guessed. */
export interface Field<T = unknown> {
  value: T | null;
  quote: string | null;
  confidence: number; // 0..1
  status: FieldStatus;
  sourceUrl?: string;
}
export const fieldOf = <T extends z.ZodType>(t: T) =>
  z.object({
    value: t.nullable(),
    quote: z.string().nullable(),
    confidence: z.number().min(0).max(1),
    status: FieldStatus,
    sourceUrl: z.string().optional(),
  });

export const DocumentRequirement = z.object({
  documentTypeId: z.string(), // canonical document_type slug: sop, cv, lor, transcript...
  required: z.boolean(),
  wordLimit: z.number().nullable(),
  pageLimit: z.number().nullable(),
  format: z.string().nullable(),
  instructions: z.string().nullable(),
  aiPolicy: z.string().nullable(),
  quote: z.string().nullable(),
  sourceUrl: z.string().optional(),
});
export type DocumentRequirement = z.infer<typeof DocumentRequirement>;

export const LanguageTestReq = z.object({
  test: z.string(),
  minOverall: z.number(),
  minSubscore: z.number().nullable(),
});

export const Deadline = z.object({
  round: z.string(),
  at: z.string(), // ISO instant
  timeZone: z.string(), // IANA
});
export type Deadline = z.infer<typeof Deadline>;

export const ScholarshipFound = z.object({
  name: z.string(),
  funder: z.string().nullable(),
  coverage: z.string().nullable(),
  eligibilityText: z.string().nullable(),
  deadline: z.string().nullable(),
  url: z.string().nullable(),
  quote: z.string(),
});
export type ScholarshipFound = z.infer<typeof ScholarshipFound>;

export const ApplicationStepHint = z.object({
  text: z.string(),
  quote: z.string(),
  separateUniversityApplication: z.boolean().optional(),
});

/** Facts lane: every value carries a quote and confidence. */
export const ExtractedFacts = z.object({
  credits: fieldOf(z.number()),
  durationMonths: fieldOf(z.number()),
  degreeLevel: fieldOf(Level),
  acceptedFields: fieldOf(z.array(z.string())),
  minGrade: fieldOf(z.object({ value: z.number(), scale: z.string() })),
  languageTests: fieldOf(z.array(LanguageTestReq)),
  prerequisiteCredits: fieldOf(z.array(z.object({ credits: z.number(), area: z.string() }))),
  workExperienceMonths: fieldOf(z.number()),
  tuitionCurrency: fieldOf(z.string()),
  tuitionTotal: fieldOf(z.number()),
  tuitionFirstInstalment: fieldOf(z.number()),
  deadlines: fieldOf(z.array(Deadline)),
  lateApplication: fieldOf(z.object({ at: z.string(), timeZone: z.string(), label: z.string().optional() })),
  applicationFee: fieldOf(z.object({ amountMinor: z.number().int(), currency: z.string() })),
  startDate: fieldOf(z.string()),
  endDate: fieldOf(z.string()),
  selectionCriteria: fieldOf(z.array(z.string())),
  documents: fieldOf(z.array(DocumentRequirement)),
});
export type ExtractedFacts = z.infer<typeof ExtractedFacts>;
export type FactKey = keyof ExtractedFacts;

/** Editorial lane: AI-drafted marketing copy. Never used for eligibility. */
export const EditorialCopy = z.object({
  about: z.string().nullable(),
  campus: z.string().nullable(),
  studentLife: z.string().nullable(),
  career: z.string().nullable(),
  keywords: z.array(z.string()),
  aiDrafted: z.literal(true),
  humanApproved: z.boolean(),
});
export type EditorialCopy = z.infer<typeof EditorialCopy>;

export const ExtractedProgram = z.object({
  programCode: z.string(),
  admissionPeriod: z.string(),
  sourceUrl: z.string(),
  contentHash: z.string(),
  facts: ExtractedFacts,
  scholarshipsFound: z.array(ScholarshipFound),
  applicationSteps: z.array(ApplicationStepHint),
  notes: z.array(z.string()),
  editorial: EditorialCopy.nullable(),
});
export type ExtractedProgram = z.infer<typeof ExtractedProgram>;

export const ScholarshipRequirements = z.object({
  applicationMode: z.enum([
    "separate_application",
    "automatic_with_admission",
    "nomination_by_university",
    "unknown",
  ]),
  applyUrl: fieldOf(z.string()),
  needsAccount: fieldOf(z.boolean()),
  eligibilityCriteria: z.array(
    z.object({
      kind: z.enum(["nationality", "level", "programme_list", "min_gpa", "language", "work_experience", "age", "other"]),
      value: z.unknown(),
      quote: z.string(),
    }),
  ),
  documents: z.array(DocumentRequirement.extend({ language: z.string().nullable(), templateUrl: z.string().nullable(), signedBy: z.string().nullable() })),
  essayPrompts: z.array(z.object({ prompt: z.string(), wordLimit: z.number().nullable(), emphasis: z.string().nullable(), quote: z.string() })),
  references: fieldOf(z.object({ count: z.number(), whoMayWrite: z.string().nullable(), submission: z.string().nullable() })),
  selectionCriteria: z.array(z.object({ criterion: z.string(), weight: z.number().nullable(), quote: z.string() })),
  deadlines: z.array(
    z.object({
      kind: z.enum(["submission", "notification", "acceptance"]),
      at: z.string().nullable(),
      dependsOnAdmission: z.boolean(),
      timeZone: z.string().nullable(),
      quote: z.string(),
    }),
  ),
  award: fieldOf(z.object({ amount: z.string().nullable(), coverage: z.array(z.string()), durationMonths: z.number().nullable(), obligations: z.array(z.string()) })),
  renewal: fieldOf(z.string()),
});
export type ScholarshipRequirements = z.infer<typeof ScholarshipRequirements>;

export const AdmissionPeriod = z.object({
  id: z.string(),
  portalPeriodId: z.string(), // e.g. "30"
  portalPeriodCode: z.string(), // e.g. "HT_2027"
  label: z.string(),
  term: z.enum(["autumn", "spring"]),
  year: z.number(),
  status: z.enum(["upcoming", "open", "closed"]),
});
export type AdmissionPeriod = z.infer<typeof AdmissionPeriod>;

/** Time-sensitive fields that need verification after clone. */
export const TIME_SENSITIVE: FactKey[] = [
  "deadlines",
  "lateApplication",
  "applicationFee",
  "tuitionTotal",
  "tuitionFirstInstalment",
  "languageTests",
  "documents",
  "startDate",
  "endDate",
];

export interface Edition {
  id: string;
  programId: string;
  programCode: string;
  admissionPeriod: string; // admission period id
  academicYear: string;
  status: "expected" | "open" | "closed" | "archived";
  reviewStatus: "draft" | "in_review" | "published";
  facts: ExtractedFacts;
  editorial: EditorialCopy | null;
  sourceUrls: { kind: SourceKind; url: string; contentHash: string | null }[];
  siEligible?: { value: boolean; source: string; page?: number } | null;
  verifiedAt: string | null;
  clonedFromEditionId: string | null;
}

export interface Program {
  id: string;
  slug: string;
  name: string;
  university: string;
  level: Level;
  language: string;
  codeHistory: { code: string; admissionPeriod: string }[];
}

export type IngestionEvent =
  | { type: "edition.published"; editionId: string; programId: string; changedFields: string[]; at: string }
  | { type: "program.changed"; programId: string; at: string };
