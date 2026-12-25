import type { DocumentProject, DocumentVersion } from "@/contracts";
import type {
  Folder, InterviewAnswer, InterviewQuestion, ShareGrant, StoredFile, StoryEntry, WritingTemplate, DocumentTypeDef, DocumentTone, DocumentLength, ReviewState,
} from "./types";
import type { ProfilePatch } from "@/contracts";
import { DOCUMENT_TYPES } from "./doc-types";
import { SEED_TEMPLATES } from "./templates";

export interface ProjectMeta {
  /** Which scholarship essay prompt (ScholarshipRequirements.essayPrompts[].id). */
  promptId?: string;
  slotConsumed: boolean;
  acknowledgedAiPolicy: boolean;
  tone: DocumentTone;
  length: DocumentLength;
  interview: { questions: InterviewQuestion[]; answers: InterviewAnswer[]; done: boolean };
  folderId: string | null;
  review: ReviewState | null;
  reviewReason: string | null;
  deletedAt: string | null;
  contextVersion?: string;
  language?: string;
}
export interface ProjectRecord { project: DocumentProject; meta: ProjectMeta }

export interface ProfileProposal {
  id: string; userId: string; fileId: string; patch: ProfilePatch;
  items: { path: string; value: unknown; quote?: string }[];
  status: "pending" | "confirmed" | "dismissed"; createdAt: string;
}

/** Persistence port. In-memory here; the Prisma implementation maps to WS-A's `document`, `document_version` tables (see status Asks). */
export interface DocumentsRepo {
  saveProject(rec: ProjectRecord): Promise<void>;
  getProject(id: string): Promise<ProjectRecord | null>;
  findProject(userId: string, targetKey: string, docType: string, promptId?: string): Promise<ProjectRecord | null>;
  listProjects(userId: string, opts?: { includeDeleted?: boolean }): Promise<ProjectRecord[]>;
  addVersion(v: DocumentVersion): Promise<void>;
  listVersions(projectId: string): Promise<DocumentVersion[]>;
  getVersion(id: string): Promise<DocumentVersion | null>;
  listStories(userId: string): Promise<StoryEntry[]>;
  upsertStory(s: StoryEntry): Promise<void>;
  deleteStory(userId: string, id: string): Promise<void>;
  saveFolder(f: Folder): Promise<void>;
  listFolders(userId: string): Promise<Folder[]>;
  saveFile(f: StoredFile): Promise<void>;
  getFile(id: string): Promise<StoredFile | null>;
  listFiles(userId: string, opts?: { includeDeleted?: boolean }): Promise<StoredFile[]>;
  /** Soft-deleted projects/files with deletedAt <= cutoff (ISO). Used by the purge job. */
  listSoftDeleted(cutoffIso: string): Promise<{ projects: ProjectRecord[]; files: StoredFile[] }>;
  /** Files of any user still waiting for a direct upload (scan "pending") and created at or before cutoff (ISO). Used by the purge job. */
  listStalePending(cutoffIso: string): Promise<StoredFile[]>;
  hardDeleteFile(id: string): Promise<void>;
  hardDeleteProject(id: string): Promise<void>;
  saveGrant(g: ShareGrant): Promise<void>;
  listGrants(filter: { ownerId?: string; advisorId?: string }): Promise<ShareGrant[]>;
  saveProposal(p: ProfileProposal): Promise<void>;
  getProposal(id: string): Promise<ProfileProposal | null>;
  listTemplates(filter?: { docType?: string; status?: WritingTemplate["status"] }): Promise<WritingTemplate[]>;
  saveTemplate(t: WritingTemplate): Promise<void>;
  /** Hard-deletes folders, stories, proposals and grants of a user (projects/files are removed individually so storage is cleaned). */
  deleteUserData(userId: string): Promise<void>;
  listDocumentTypes(): Promise<DocumentTypeDef[]>;
  saveDocumentType(t: DocumentTypeDef): Promise<void>;
}

export const targetKey = (t: { type: string; id: string }) => `${t.type}:${t.id}`;

export function createMemoryRepo(): DocumentsRepo {
  const projects = new Map<string, ProjectRecord>();
  const versions = new Map<string, DocumentVersion>();
  const stories = new Map<string, StoryEntry>();
  const folders = new Map<string, Folder>();
  const files = new Map<string, StoredFile>();
  const grants = new Map<string, ShareGrant>();
  const proposals = new Map<string, ProfileProposal>();
  const templates = new Map<string, WritingTemplate>(SEED_TEMPLATES.map((t) => [t.id, t]));
  const types = new Map<string, DocumentTypeDef>(DOCUMENT_TYPES.map((t) => [t.key, t]));
  const clone = <T,>(x: T): T => structuredClone(x);
  return {
    async saveProject(r) { projects.set(r.project.id, clone(r)); },
    async getProject(id) { const r = projects.get(id); return r ? clone(r) : null; },
    async findProject(userId, key, docType, promptId) {
      const r = [...projects.values()].find((p) => p.project.userId === userId && targetKey(p.project.target) === key && p.project.docType === docType
        && !p.meta.deletedAt && (promptId === undefined || p.meta.promptId === promptId));
      return r ? clone(r) : null;
    },
    async listProjects(userId, o) { return [...projects.values()].filter((p) => p.project.userId === userId && (o?.includeDeleted || !p.meta.deletedAt)).map(clone); },
    async addVersion(v) { versions.set(v.id, clone(v)); },
    async listVersions(pid) { return [...versions.values()].filter((v) => v.projectId === pid).sort((a, b) => a.number - b.number).map(clone); },
    async getVersion(id) { const v = versions.get(id); return v ? clone(v) : null; },
    async listStories(u) { return [...stories.values()].filter((s) => s.userId === u).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)).map(clone); },
    async upsertStory(s) {
      // unique (userId, topic), like the database: a second write to a topic updates the first
      const same = [...stories.values()].find((x) => x.userId === s.userId && x.topic === s.topic);
      if (same) stories.set(same.id, { ...same, text: s.text, updatedAt: s.updatedAt }); else stories.set(s.id, clone(s));
    },
    async deleteStory(u, id) { if (stories.get(id)?.userId === u) stories.delete(id); },
    async saveFolder(f) { folders.set(f.id, clone(f)); },
    async listFolders(u) { return [...folders.values()].filter((f) => f.userId === u).map(clone); },
    async saveFile(f) { files.set(f.id, clone(f)); },
    async getFile(id) { const f = files.get(id); return f ? clone(f) : null; },
    async listFiles(u, o) { return [...files.values()].filter((f) => f.userId === u && (o?.includeDeleted || !f.deletedAt)).map(clone); },
    async listSoftDeleted(c) {
      return {
        projects: [...projects.values()].filter((p) => p.meta.deletedAt && p.meta.deletedAt <= c).map(clone),
        files: [...files.values()].filter((f) => f.deletedAt && f.deletedAt <= c).map(clone),
      };
    },
    async listStalePending(c) { return [...files.values()].filter((f) => f.scan === "pending" && Date.parse(f.createdAt) <= Date.parse(c)).map(clone); },
    async hardDeleteFile(id) { files.delete(id); for (const [k, g] of grants) if (g.fileId === id) grants.delete(k); },
    async hardDeleteProject(id) {
      projects.delete(id);
      for (const [k, v] of versions) if (v.projectId === id) versions.delete(k);
      for (const [k, g] of grants) if (g.projectId === id) grants.delete(k);
    },
    async saveGrant(g) { grants.set(g.id, clone(g)); },
    async listGrants(f) { return [...grants.values()].filter((g) => (!f.ownerId || g.ownerId === f.ownerId) && (!f.advisorId || g.advisorId === f.advisorId)).map(clone); },
    async saveProposal(p) { proposals.set(p.id, clone(p)); },
    async getProposal(id) { const p = proposals.get(id); return p ? clone(p) : null; },
    async listTemplates(f) { return [...templates.values()].filter((t) => (!f?.docType || t.docType === f.docType) && (!f?.status || t.status === f.status)).map(clone); },
    async saveTemplate(t) { templates.set(t.id, clone(t)); },
    async deleteUserData(u) {
      for (const [k, v] of stories) if (v.userId === u) stories.delete(k);
      for (const [k, v] of folders) if (v.userId === u) folders.delete(k);
      for (const [k, v] of proposals) if (v.userId === u) proposals.delete(k);
      for (const [k, v] of grants) if (v.ownerId === u) grants.delete(k);
    },
    async listDocumentTypes() { return [...types.values()].map(clone); },
    async saveDocumentType(t) { types.set(t.key, clone(t)); },
  };
}
