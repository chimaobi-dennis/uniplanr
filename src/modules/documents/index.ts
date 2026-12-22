import { selectModule } from "../_shared/select";
import { createDocumentsFake } from "./fake";
import { createDocumentsReal } from "./real";
export type {
  DocumentsApi, StartInfo, StartOptions, ChecklistItem, DocumentCheckReport, ProjectView, DraftOptions, ReviseOptions, UploadInput, ProfileProposalView,
} from "./api";
export type { ContextInspection } from "./context";
export type { LimitStatus } from "./limits";
export type {
  DocumentTone, DocumentLength, StoryEntry, Folder, StoredFile, ShareGrant, ReviewState, UsageMeter, WritingTemplate, DocumentTypeDef, InterviewQuestion, InterviewAnswer,
} from "./types";
export { createDocumentsFake } from "./fake";
export { configureDocuments, registerDocumentAiHandlers } from "./real";
export type { DocumentsInfra, DocumentsModuleDeps } from "./real";
export { createPrismaRepo } from "./prisma-repo";
export { createSupabaseStorage } from "./supabase-storage";
export { createDocumentsService } from "./service";
export { createMemoryRepo } from "./repo";
export type { DocumentsRepo } from "./repo";
export { DOCUMENT_TYPES } from "./doc-types";
export { INTEGRITY_NOTICE } from "./service";
export { limitStatus, effectiveWordLimit } from "./limits";
export { wordCount } from "./text";
export { documentStartHref, documentHref, parseTargetParam } from "./links";

export const getDocuments = selectModule("documents", { fake: () => createDocumentsFake(), real: createDocumentsReal });

// Test/eval support (synthetic neighbours + scripted offline writer). Not used by app code.
export { createTestKit, synthEditions, synthScholarship } from "./testkit";
export type { TestKit, ScriptedAiOptions } from "./testkit";

/** Account export/delete participant (E6). The composition root registers it via getDataParticipant(). */
export const documentsParticipant = {
  name: "documents",
  async export(userId: string) {
    const d = getDocuments();
    const [projects, files, stories] = await Promise.all([d.listProjects(userId), d.listFiles(userId), d.listStories(userId)]);
    return {
      projects: projects.map((p) => ({ id: p.id, docType: p.docType, target: p.target, status: p.status, createdAt: p.createdAt })),
      files: files.map((f) => ({ id: f.id, name: f.name, docType: f.docType, sizeBytes: f.sizeBytes, createdAt: f.createdAt })),
      stories: stories.map((s) => ({ topic: s.topic, text: s.text })),
    };
  },
  async delete(userId: string) { await getDocuments().deleteAllForUser(userId); },
};

export function getDataParticipant() { return documentsParticipant; }
