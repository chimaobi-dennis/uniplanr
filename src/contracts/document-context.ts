import { z } from "zod";
import { IdSchema, InstantSchema, ProvenanceSchema, SourceRefSchema } from "./common";

/** Canonical document-type catalogue key (LEGACY_PARITY M7). Catalogue is data; these are well-known keys. */
export const DocumentTypeKeySchema = z.string().regex(/^[a-z][a-z0-9_]*$/);
export type DocumentTypeKey = z.infer<typeof DocumentTypeKeySchema>;
export const WellKnownDocumentTypes = [
  "sop", "cv", "lor", "motivation_letter", "scholarship_essay", "transcript", "degree_certificate",
  "passport", "language_test", "recommendation_request", "portfolio", "other",
] as const;

/** A document a programme or scholarship asks for (typed, with limits and AI policy). */
export const DocumentRequirementSchema = z.object({
  type: DocumentTypeKeySchema,
  required: z.boolean(),
  language: z.string().optional(),
  wordLimit: z.number().int().positive().optional(),
  pageLimit: z.number().int().positive().optional(),
  format: z.string().optional(),
  instructions: z.string().optional(),
  templateUrl: z.string().url().optional(),
  signedBy: z.string().optional(),
  /** If a university restricts AI assistance for this document, the writing space shows it first. */
  aiAssistance: z.enum(["allowed", "restricted", "forbidden", "unspecified"]).default("unspecified"),
  aiAssistanceNote: z.string().optional(),
  provenance: ProvenanceSchema.optional(),
});
export type DocumentRequirement = z.infer<typeof DocumentRequirementSchema>;

/** The target a document is written for: a programme edition or a scholarship edition. */
export const DocumentTargetSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("program_edition"), id: IdSchema }),
  z.object({ type: z.literal("scholarship_edition"), id: IdSchema }),
]);
export type DocumentTarget = z.infer<typeof DocumentTargetSchema>;

export const DocumentProjectStatusSchema = z.enum(["interview", "outline", "drafting", "revising", "checked", "ready", "archived"]);

/** One deliverable for one target = one document slot. */
export const DocumentProjectSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  target: DocumentTargetSchema,
  docType: DocumentTypeKeySchema,
  /** Which scholarship essay prompt (ScholarshipRequirements.essayPrompts[].id), when the target is a scholarship. */
  promptId: z.string().optional(),
  /** Scholarship targets: the programme edition the student applies to (context for the essay). */
  appliedProgramEditionId: IdSchema.optional(),
  status: DocumentProjectStatusSchema,
  revisionsUsed: z.number().int().nonnegative(),
  currentVersionId: IdSchema.nullable(),
  isAiGenerated: z.boolean(),
  createdAt: InstantSchema,
  updatedAt: InstantSchema,
});
export type DocumentProject = z.infer<typeof DocumentProjectSchema>;

export const DocumentVersionSchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  number: z.number().int().positive(),
  body: z.string(),
  wordCount: z.number().int().nonnegative(),
  createdBy: z.enum(["student", "ai", "advisor"]),
  createdAt: InstantSchema,
});
export type DocumentVersion = z.infer<typeof DocumentVersionSchema>;

/** Context pack assembled deterministically and versioned; inspectable by the student ("what Uniplanr knows"). */
export const DocumentContextSchema = z.object({
  version: z.string(),
  target: DocumentTargetSchema,
  docType: DocumentTypeKeySchema,
  requirement: DocumentRequirementSchema,
  /** Programme facts (courses, focus, selection criteria, university guidance) or scholarship prompt/criteria/funder values. */
  targetFacts: z.object({
    name: z.string(),
    university: z.string().optional(),
    description: z.string().optional(),
    courses: z.array(z.string()).default([]),
    selectionCriteria: z.array(z.string()).default([]),
    guidanceQuotes: z.array(SourceRefSchema).default([]),
    essayPrompt: z.string().optional(), // verbatim, scholarships
    funderMission: z.string().optional(),
  }),
  /** For scholarship targets: the programme the student is applying to. */
  appliedProgramEditionId: IdSchema.optional(),
  profileSummary: z.record(z.string(), z.unknown()),
  matchReasons: z.array(z.string()).default([]),
  knowledgeEntryIds: z.array(IdSchema).default([]),
  otherDocumentIds: z.array(IdSchema).default([]),
  storyBank: z.array(z.object({ topic: z.string(), text: z.string() })).default([]),
});
export type DocumentContext = z.infer<typeof DocumentContextSchema>;

export const DocumentCheckResultSchema = z.object({
  withinLimit: z.boolean(),
  wordCount: z.number().int(),
  unverifiedProgramFacts: z.array(z.string()),
  placeholders: z.array(z.string()),
  criteria: z.array(z.object({ criterion: z.string(), addressed: z.boolean(), note: z.string().optional() })),
});
export type DocumentCheckResult = z.infer<typeof DocumentCheckResultSchema>;
