import type {
  DocumentCheckResult, DocumentContext, DocumentProject, DocumentRequirement, DocumentTarget, DocumentVersion, ProfilePatch,
} from "@/contracts";
import type { ContextInspection } from "./context";
import type {
  DocumentLength, DocumentTone, DocumentTypeDef, Folder, InterviewAnswer, InterviewQuestion, ReviewState, ShareGrant, StoredFile,
  StoryEntry, UsageMeter, WritingTemplate,
} from "./types";
import type { LimitStatus } from "./limits";

export interface StartOptions { promptId?: string; appliedProgramEditionId?: string; acknowledgedAiPolicy?: boolean }
export interface StartInfo {
  requirement: DocumentRequirement;
  aiPolicy: { level: DocumentRequirement["aiAssistance"]; note?: string; mustAcknowledge: boolean; aiBlocked: boolean };
  usage: UsageMeter;
  existingProjectId: string | null;
  templates: WritingTemplate[];
  /** Always shown in the UI before and inside the editor. */
  integrityNotice: string;
}
export interface DocumentCheckReport extends DocumentCheckResult {
  limit: LimitStatus;
  unsupportedPersonalClaims: string[];
  consistency: { issue: string }[];
  injectionFlags: string[];
  /** True when nothing blocks export-as-ready. */
  readyToExport: boolean;
}
export interface ProjectView { project: DocumentProject; folderId: string | null; tone: DocumentTone; length: DocumentLength; aiBlocked: boolean; slotConsumed: boolean; title: string; deletedAt: string | null }
export interface ChecklistItem {
  type: string; name: string; required: boolean; wordLimit?: number; pageLimit?: number; writable: boolean;
  status: "missing" | "drafting" | "ready" | "uploaded";
  projectId: string | null; fileId: string | null; promptId?: string;
}
export interface DraftOptions { tone?: DocumentTone; length?: DocumentLength }
export interface ReviseOptions extends DraftOptions { paragraphIndex?: number }
export interface UploadInput { name: string; bytes: Uint8Array; docType: string; target?: DocumentTarget; mime?: string; isAiGenerated?: boolean }
export interface ProfileProposalView { id: string; fileId: string; items: { path: string; value: unknown; quote?: string }[]; patch: ProfilePatch; status: "pending" | "confirmed" | "dismissed" }

/** Public API of the documents module. Every student-scoped call checks ownership; callers pass the authenticated user id. */
export interface DocumentsApi {
  // ── project lifecycle (WS-G / WS-I entry points)
  getStartInfo(userId: string, target: DocumentTarget, docType: string, opts?: StartOptions): Promise<StartInfo>;
  /** Creates (or returns) the project; no slot is consumed here. */
  startDocument(userId: string, target: DocumentTarget, docType: string, opts?: StartOptions): Promise<DocumentProject>;
  getProject(userId: string, projectId: string): Promise<ProjectView>;
  listProjects(userId: string): Promise<DocumentProject[]>;
  checklist(userId: string, target: DocumentTarget): Promise<ChecklistItem[]>;
  // ── context
  buildContext(userId: string, projectId: string): Promise<DocumentContext>;
  inspectContext(userId: string, projectId: string): Promise<ContextInspection>;
  // ── interview + story bank
  interview(userId: string, projectId: string, answers?: { questionId: string; answer: string }[]): Promise<{ questions: InterviewQuestion[]; answers: InterviewAnswer[]; done: boolean; reused: string[] }>;
  listStories(userId: string): Promise<StoryEntry[]>;
  saveStory(userId: string, topic: string, text: string): Promise<StoryEntry>;
  deleteStory(userId: string, id: string): Promise<void>;
  // ── writing
  draft(userId: string, projectId: string, opts?: DraftOptions): Promise<DocumentVersion>;
  revise(userId: string, projectId: string, instruction: string, opts?: ReviseOptions): Promise<DocumentVersion>;
  saveEdit(userId: string, projectId: string, body: string): Promise<DocumentVersion>;
  restoreVersion(userId: string, projectId: string, versionId: string): Promise<DocumentVersion>;
  listVersions(userId: string, projectId: string): Promise<DocumentVersion[]>;
  limitStatus(userId: string, projectId: string, body?: string): Promise<LimitStatus>;
  check(userId: string, projectId: string): Promise<DocumentCheckReport>;
  exportDocument(userId: string, projectId: string, format: "pdf" | "docx"): Promise<{ url: string; fileId: string; markedReady: boolean; warnings: string[] }>;
  usage(userId: string, projectId?: string): Promise<UsageMeter>;
  // ── store
  uploadFile(userId: string, input: UploadInput): Promise<StoredFile>;
  /** Refused with `provider_unavailable` when the storage adapter cannot take browser uploads. The file stays hidden until completed. */
  createDirectUpload(userId: string, input: { name: string; mime: string; sizeBytes: number; docType: string; target?: DocumentTarget }): Promise<{ fileId: string; uploadUrl: string; expiresInSeconds: number }>;
  /**
   * Reads the uploaded object back, checks size and kind, scans it and makes the file usable; marks the plan step when the upload
   * was created with a target. Oversized, unsupported and infected objects are deleted. Idempotent once finished.
   */
  completeDirectUpload(userId: string, fileId: string): Promise<StoredFile>;
  /** Drops a direct upload that never completed (record and any bytes). A finished file is left alone. */
  abandonDirectUpload(userId: string, fileId: string): Promise<void>;
  listFiles(userId: string, filter?: { folderId?: string }): Promise<StoredFile[]>;
  listFolders(userId: string): Promise<(Folder & { count: number })[]>;
  downloadUrl(userId: string, fileId: string): Promise<string>;
  deleteProject(userId: string, projectId: string): Promise<void>;
  restoreProject(userId: string, projectId: string): Promise<void>;
  deleteFile(userId: string, fileId: string): Promise<void>;
  restoreFile(userId: string, fileId: string): Promise<void>;
  /** Hard-deletes everything soft-deleted for longer than the retention window. Idempotent; run daily by a job. */
  purgeDeletedCounts(olderThan?: Date): Promise<{ projects: number; files: number }>;
  /** Same purge, returning the total rows removed: the shape the composition root's purge job expects. `olderThan` overrides the retention cutoff. */
  purgeDeleted(olderThan?: Date): Promise<number>;
  /** Account deletion / E6: removes all documents, versions, stories, files and bytes for the user. */
  deleteAllForUser(userId: string): Promise<void>;
  // ── sharing + advisor review
  grantAdvisorAccess(userId: string, advisorId: string, subject: { projectId?: string; fileId?: string }): Promise<ShareGrant>;
  revokeGrant(userId: string, grantId: string): Promise<void>;
  listGrants(userId: string): Promise<ShareGrant[]>;
  advisorList(advisorId: string): Promise<{ grant: ShareGrant; title: string; docType: string; review: ReviewState | null }[]>;
  advisorRead(advisorId: string, grantId: string): Promise<{ title: string; body: string; versionId: string | null; fileUrl: string | null; review: ReviewState | null }>;
  advisorSetReview(advisorId: string, grantId: string, state: ReviewState, reason?: string): Promise<void>;
  // ── import
  proposeProfileFromUpload(userId: string, fileId: string): Promise<ProfileProposalView | null>;
  confirmProfileProposal(userId: string, proposalId: string, acceptPaths: string[]): Promise<void>;
  dismissProfileProposal(userId: string, proposalId: string): Promise<void>;
  // ── catalogue / templates (also used by WS-J2's editors)
  listDocumentTypes(): Promise<DocumentTypeDef[]>;
  saveDocumentType(actorId: string, t: DocumentTypeDef): Promise<void>;
  listTemplates(docType?: string): Promise<WritingTemplate[]>;
  saveTemplate(actorId: string, t: WritingTemplate): Promise<WritingTemplate>;
}
