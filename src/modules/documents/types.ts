/**
 * Module-local types for WS-M. Shared shapes (DocumentProject, DocumentVersion, DocumentContext,
 * DocumentRequirement, DocumentTarget, DocumentCheckResult) come from `@/contracts`.
 * TODO(contracts): story bank, folders, files, review states and grants are proposed as RFC additions (see status file).
 */
import { z } from "zod";
import { DocumentTargetSchema, DocumentTypeKeySchema, IdSchema, InstantSchema } from "@/contracts";

export const DocumentTone = z.enum(["formal", "warm", "direct", "academic"]);
export type DocumentTone = z.infer<typeof DocumentTone>;
export const DocumentLength = z.enum(["shorter", "same", "longer"]);
export type DocumentLength = z.infer<typeof DocumentLength>;

export const StoryEntrySchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  /** The interview question this answers (or a topic key). */
  topic: z.string(),
  text: z.string(),
  sourceProjectId: IdSchema.optional(),
  createdAt: InstantSchema,
  updatedAt: InstantSchema,
});
export type StoryEntry = z.infer<typeof StoryEntrySchema>;

export const InterviewAnswerSchema = z.object({ questionId: z.string(), question: z.string(), answer: z.string() });
export type InterviewAnswer = z.infer<typeof InterviewAnswerSchema>;
export interface InterviewQuestion { id: string; text: string; topic: string; hint?: string }
export interface InterviewState { questions: InterviewQuestion[]; answers: InterviewAnswer[]; done: boolean }

/** Review states for advisor workflow (LEGACY_PARITY M14). */
export const ReviewStateSchema = z.enum(["uploaded", "in_review", "verified", "needs_changes"]);
export type ReviewState = z.infer<typeof ReviewStateSchema>;

export const FolderSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  /** Auto-created per programme or scholarship edition; null target = a manual folder. */
  target: DocumentTargetSchema.nullable(),
  name: z.string(),
  createdAt: InstantSchema,
});
export type Folder = z.infer<typeof FolderSchema>;

export const ScanStatusSchema = z.enum(["pending", "clean", "infected", "skipped"]);
export type ScanStatus = z.infer<typeof ScanStatusSchema>;

/** An uploaded or exported file. Bytes live in object storage (encrypted); this row is metadata. */
export const StoredFileSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  folderId: IdSchema.nullable(),
  projectId: IdSchema.nullable(),
  docType: DocumentTypeKeySchema,
  name: z.string(),
  mime: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  storageKey: z.string(),
  contentHash: z.string(),
  language: z.string().nullable(),
  wordCount: z.number().int().nonnegative().nullable(),
  isAiGenerated: z.boolean(),
  scan: ScanStatusSchema,
  review: ReviewStateSchema,
  reviewReason: z.string().nullable(),
  /** Extracted text (DOCX) kept for consistency checks; sanitised before any prompt use. */
  extractedText: z.string().nullable(),
  deletedAt: InstantSchema.nullable(),
  createdAt: InstantSchema,
});
export type StoredFile = z.infer<typeof StoredFileSchema>;

/** Explicit grant to the student's assigned advisor. No public folders, no peer sharing. */
export const ShareGrantSchema = z.object({
  id: IdSchema,
  ownerId: IdSchema,
  advisorId: IdSchema,
  /** Exactly one of project/file. */
  projectId: IdSchema.nullable(),
  fileId: IdSchema.nullable(),
  grantedAt: InstantSchema,
  revokedAt: InstantSchema.nullable(),
});
export type ShareGrant = z.infer<typeof ShareGrantSchema>;

export interface UsageMeter {
  plan: string;
  documentsLimit: number | null;
  documentsUsed: number;
  documentsRemaining: number | null;
  revisionsPerDocument: number;
  revisionsUsed: number;
  revisionsRemaining: number;
  resetsAt: string;
  /** Present when the student cannot start another AI document; one offer only. */
  upgradeOffer: { requiredPlan: "pro" | "premium"; message: string } | null;
}

/** Writing template, edited by admins (WS-J2). Available to every plan, including free. */
export const WritingTemplateSchema = z.object({
  id: IdSchema,
  docType: DocumentTypeKeySchema,
  title: z.string(),
  language: z.string().default("en"),
  /** Markdown-ish skeleton with [placeholders]. */
  body: z.string(),
  guidance: z.array(z.string()).default([]),
  status: z.enum(["draft", "published", "archived"]),
  version: z.number().int().positive(),
});
export type WritingTemplate = z.infer<typeof WritingTemplateSchema>;

export const DocumentTypeDefSchema = z.object({
  key: DocumentTypeKeySchema,
  name: z.string(),
  abbreviation: z.string().optional(),
  instructions: z.string(),
  /** Types the student writes with Uniplanr (vs uploads). */
  writable: z.boolean(),
  /** Types that may be uploaded for the checklist. */
  uploadable: z.boolean(),
});
export type DocumentTypeDef = z.infer<typeof DocumentTypeDefSchema>;

export interface ProgrammeFactSet {
  /** Normalised names the draft may cite. */
  courses: string[];
  programmeName: string;
  universityName: string;
  credits?: number;
  durationMonths?: number;
  tuitionTotalMinor?: number;
  applicationFeeMinor?: number;
}
