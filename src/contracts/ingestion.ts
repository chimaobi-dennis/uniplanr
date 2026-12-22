import { z } from "zod";
import { CurrencyCodeSchema, IdSchema, InstantSchema, SourceRefSchema } from "./common";
import { DegreeLevelSchema } from "./profile";
import { ProgramRequirementsSchema, EditionDeadlinesSchema, TuitionSchema } from "./program";
import { ScholarshipRequirementsSchema } from "./scholarship";
import { StepTemplateSchema } from "./guide";

/** A row scraped/pasted from the admissions portal listing. Deterministic parse, no AI. */
export const RawProgramSchema = z.object({
  programCode: z.string(),
  name: z.string(),
  university: z.string(),
  level: DegreeLevelSchema.optional(),
  language: z.string().optional(),
  credits: z.number().optional(),
  periodCode: z.string().optional(),
  portalUrl: z.string().url().optional(),
  tuition: z.object({ amountMinor: z.number().int(), currency: CurrencyCodeSchema }).optional(),
  raw: z.record(z.string(), z.unknown()).optional(),
});
export type RawProgram = z.infer<typeof RawProgramSchema>;

/** Extracted field: value + source quote + confidence. Unreadable -> status "unknown", never guessed. */
export const ExtractedFieldSchema = <T extends z.ZodType>(value: T) =>
  z.object({
    value: value.nullable(),
    quote: z.string().optional(),
    source: SourceRefSchema.optional(),
    confidence: z.number().min(0).max(1),
    status: z.enum(["extracted", "unknown", "needs_verification"]),
  });

export const ExtractedProgramSchema = z.object({
  programCode: z.string().optional(),
  name: ExtractedFieldSchema(z.string()),
  deadlines: ExtractedFieldSchema(EditionDeadlinesSchema),
  tuition: ExtractedFieldSchema(TuitionSchema),
  requirements: ExtractedFieldSchema(ProgramRequirementsSchema),
  editorial: ExtractedFieldSchema(z.object({ about: z.string().optional(), career: z.string().optional() })).optional(),
  /** Scholarships spotted on the page -> draft scholarships. */
  scholarships: z.array(ExtractedFieldSchema(ScholarshipRequirementsSchema.partial().extend({ name: z.string() }))).default([]),
  /** Application steps found on the university page -> draft programme-scope overrides. */
  stepDrafts: z.array(StepTemplateSchema.partial()).default([]),
  model: z.string().optional(),
  promptVersion: z.string().optional(),
});
export type ExtractedProgram = z.infer<typeof ExtractedProgramSchema>;

export const AnomalyFlagSchema = z.enum([
  "fee_change_over_25pct", "deadline_earlier", "requirement_removed", "credits_changed", "duration_changed", "language_score_lowered", "not_listed_this_year",
]);
export type AnomalyFlag = z.infer<typeof AnomalyFlagSchema>;

export const FieldDiffSchema = z.object({
  path: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  expected: z.boolean(), // new code / date shifted ~1 year
});
export type FieldDiff = z.infer<typeof FieldDiffSchema>;

export const ReviewItemKindSchema = z.enum([
  "new_edition", "edition_diff", "match_or_create", "discontinued", "scholarship_draft", "si_row", "step_override", "link_broken", "source_changed",
]);
export const ReviewItemSchema = z.object({
  id: IdSchema,
  jobId: IdSchema,
  kind: ReviewItemKindSchema,
  subject: z.object({ type: z.enum(["program", "program_edition", "scholarship", "scholarship_edition", "step_template"]), id: IdSchema.optional(), label: z.string() }),
  proposed: z.unknown(),
  diffs: z.array(FieldDiffSchema).default([]),
  evidence: z.array(SourceRefSchema).default([]),
  anomalies: z.array(AnomalyFlagSchema).default([]),
  summary: z.string().optional(),
  /** A row with any anomaly is never bulk-accepted. AI never publishes alone. */
  status: z.enum(["pending", "approved", "rejected", "edited"]),
  decidedBy: IdSchema.optional(),
  decidedAt: InstantSchema.optional(),
});
export type ReviewItem = z.infer<typeof ReviewItemSchema>;

export const IngestionSourceKindSchema = z.enum(["portal_listing", "university_page", "si_pdf", "csv", "manual_html"]);
export const IngestionJobSchema = z.object({
  id: IdSchema,
  kind: IngestionSourceKindSchema,
  sourceUrl: z.string().url().optional(),
  admissionPeriodId: IdSchema.optional(),
  status: z.enum(["queued", "running", "needs_review", "done", "failed"]),
  counts: z.object({ fetched: z.number().int(), extracted: z.number().int(), matched: z.number().int(), queued: z.number().int(), failed: z.number().int() }).partial().default({}),
  estimatedCostMicroUsd: z.number().int().optional(),
  costCapMicroUsd: z.number().int().optional(),
  /** Plain-language results of the run (cards parsed and skipped, with reasons), shown on the run page. */
  notes: z.array(z.string()).optional(),
  startedAt: InstantSchema.optional(),
  finishedAt: InstantSchema.optional(),
});
export type IngestionJob = z.infer<typeof IngestionJobSchema>;

/** Events emitted onto the bus (Inngest). */
export const IngestionEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("edition.published"), editionId: IdSchema, programId: IdSchema.optional(), changedFields: z.array(z.string()) }),
  z.object({ type: z.literal("edition.deadline_changed"), editionId: IdSchema, before: z.string().optional(), after: z.string().optional() }),
  z.object({ type: z.literal("scholarship.published"), scholarshipEditionId: IdSchema }),
  z.object({ type: z.literal("source.changed"), sourceUrl: z.string().url(), contentHash: z.string() }),
]);
export type IngestionEvent = z.infer<typeof IngestionEventSchema>;
