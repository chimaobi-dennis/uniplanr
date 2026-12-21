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
export type { DocumentsInfra } from "./real";
export { createDocumentsService } from "./service";
export { createMemoryRepo } from "./repo";
export type { DocumentsRepo } from "./repo";
export { DOCUMENT_TYPES } from "./doc-types";
export { INTEGRITY_NOTICE } from "./service";
export { limitStatus, effectiveWordLimit } from "./limits";
export { wordCount } from "./text";

export const getDocuments = selectModule("documents", { fake: () => createDocumentsFake(), real: createDocumentsReal });
