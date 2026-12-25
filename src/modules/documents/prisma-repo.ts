/**
 * Prisma implementation of DocumentsRepo against schema v2 (tables document_project, document_version, document_file,
 * document_folder, story_entry, share_grant, profile_proposal, writing_template, document_type).
 * Mapping notes (schema has no column for these, so they live where noted; see docs/workstreams/status/WS-M.md Asks):
 *  - project statuses `revising`/`checked` are stored as `drafting` with the real value in meta.status
 *  - project folder/deleted/review/promptId/appliedProgramEditionId/slotConsumed/tone/length/interview live in `meta` (+ folderId/deletedAt columns)
 *  - proposals keep {fileId, items, patch} inside the `patch` JSON
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { DocumentProject, DocumentVersion } from "@/contracts";
import type { DocumentsRepo, ProfileProposal, ProjectMeta, ProjectRecord } from "./repo";
import type { DocumentTypeDef, Folder, ReviewState, ShareGrant, StoredFile, StoryEntry, WritingTemplate } from "./types";
import { DOCUMENT_TYPES } from "./doc-types";
import { SEED_TEMPLATES } from "./templates";

type Json = Record<string, unknown>;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const dateOf = (s: string | null | undefined) => (s ? new Date(s) : null);
const DB_STATUS: Record<string, "interview" | "outline" | "drafting" | "ready" | "archived"> = {
  interview: "interview", outline: "outline", drafting: "drafting", revising: "drafting", checked: "drafting", ready: "ready", archived: "archived",
};


export function createPrismaRepo(db: PrismaClient): DocumentsRepo {
  const typeIds = new Map<string, string>();
  const typeSlugs = new Map<string, string>();
  async function typeId(slug: string): Promise<string> {
    const hit = typeIds.get(slug); if (hit) return hit;
    const def = DOCUMENT_TYPES.find((t) => t.key === slug);
    const row = await db.documentType.upsert({
      where: { slug }, update: {},
      create: { slug, name: def?.name ?? slug, abbreviation: def?.abbreviation, instructions: def?.instructions, isWritable: def?.writable ?? false },
    });
    typeIds.set(slug, row.id); typeSlugs.set(row.id, slug);
    return row.id;
  }
  async function slugOf(id: string | null): Promise<string> {
    if (!id) return "other";
    const hit = typeSlugs.get(id); if (hit) return hit;
    const row = await db.documentType.findUnique({ where: { id } });
    const slug = row?.slug ?? "other"; typeSlugs.set(id, slug); typeIds.set(slug, id);
    return slug;
  }

  type ProjectRow = Awaited<ReturnType<typeof db.documentProject.findFirstOrThrow>>;
  async function toProject(r: ProjectRow): Promise<ProjectRecord> {
    const m = (r.meta ?? {}) as Partial<ProjectMeta> & { status?: DocumentProject["status"]; appliedProgramEditionId?: string };
    const target = r.targetType === "program_edition" ? { type: "program_edition" as const, id: r.programEditionId! } : { type: "scholarship_edition" as const, id: r.scholarshipEditionId! };
    const project: DocumentProject = {
      id: r.id, userId: r.userId, target, docType: await slugOf(r.documentTypeId), status: m.status ?? r.status, revisionsUsed: r.revisionsUsed,
      currentVersionId: r.currentVersionId, isAiGenerated: r.isAiGenerated, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
      ...(m.promptId ? { promptId: m.promptId } : {}), ...(m.appliedProgramEditionId ? { appliedProgramEditionId: m.appliedProgramEditionId } : {}),
    };
    const meta: ProjectMeta = {
      promptId: m.promptId, slotConsumed: m.slotConsumed ?? false, acknowledgedAiPolicy: m.acknowledgedAiPolicy ?? false, tone: m.tone ?? "formal", length: m.length ?? "same",
      interview: m.interview ?? { questions: [], answers: [], done: false }, folderId: r.folderId, review: m.review ?? null, reviewReason: m.reviewReason ?? null,
      deletedAt: iso(r.deletedAt), contextVersion: m.contextVersion, language: m.language,
    };
    return { project, meta };
  }

  type FileRow = Awaited<ReturnType<typeof db.documentFile.findFirstOrThrow>>;
  async function toFile(r: FileRow): Promise<StoredFile> {
    const scan = (["pending", "clean", "infected", "skipped"].includes(r.scanStatus) ? r.scanStatus : "pending") as StoredFile["scan"];
    return {
      id: r.id, userId: r.userId, folderId: r.folderId, projectId: r.projectId, docType: await slugOf(r.documentTypeId), name: r.filename, mime: r.mimeType ?? "application/octet-stream",
      sizeBytes: r.sizeBytes ?? 0, storageKey: r.storageKey, contentHash: r.contentHash ?? "", language: r.language, wordCount: r.wordCount, isAiGenerated: r.isAiGenerated,
      scan, review: (r.reviewState === "none" ? "uploaded" : r.reviewState) as ReviewState, reviewReason: r.reviewReason, extractedText: r.extractedText,
      deletedAt: iso(r.deletedAt), createdAt: r.createdAt.toISOString(),
    };
  }

  return {
    async saveProject({ project: p, meta: m }) {
      const meta = {
        status: p.status, promptId: m.promptId ?? p.promptId, appliedProgramEditionId: p.appliedProgramEditionId, slotConsumed: m.slotConsumed, acknowledgedAiPolicy: m.acknowledgedAiPolicy,
        tone: m.tone, length: m.length, interview: m.interview, review: m.review, reviewReason: m.reviewReason, contextVersion: m.contextVersion, language: m.language,
      } as Json;
      const data = {
        userId: p.userId, targetType: p.target.type, programEditionId: p.target.type === "program_edition" ? p.target.id : null,
        scholarshipEditionId: p.target.type === "scholarship_edition" ? p.target.id : null, documentTypeId: await typeId(p.docType), status: DB_STATUS[p.status] ?? "drafting",
        currentVersionId: p.currentVersionId, isAiGenerated: p.isAiGenerated, meta: meta as never, revisionsUsed: p.revisionsUsed, folderId: m.folderId, deletedAt: dateOf(m.deletedAt),
      };
      await db.documentProject.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data });
    },
    async getProject(id) { const r = await db.documentProject.findUnique({ where: { id } }); return r ? toProject(r) : null; },
    async findProject(userId, key, docType, promptId) {
      const [type, ...rest] = key.split(":"); const tid = rest.join(":");
      const rows = await db.documentProject.findMany({
        where: { userId, deletedAt: null, documentTypeId: await typeId(docType), ...(type === "program_edition" ? { programEditionId: tid } : { scholarshipEditionId: tid }) }, orderBy: { createdAt: "asc" },
      });
      for (const r of rows) { const rec = await toProject(r); if (promptId === undefined || rec.meta.promptId === promptId) return rec; }
      return null;
    },
    async listProjects(userId, o) {
      const rows = await db.documentProject.findMany({ where: { userId, ...(o?.includeDeleted ? {} : { deletedAt: null }) }, orderBy: { createdAt: "asc" } });
      return Promise.all(rows.map(toProject));
    },
    async addVersion(v: DocumentVersion) {
      await db.documentVersion.create({ data: { id: v.id, projectId: v.projectId, version: v.number, content: v.body, wordCount: v.wordCount, isAiGenerated: v.createdBy === "ai", createdAt: new Date(v.createdAt) } });
    },
    async listVersions(projectId) {
      return (await db.documentVersion.findMany({ where: { projectId }, orderBy: { version: "asc" } })).map(toVersion);
    },
    async getVersion(id) { const r = await db.documentVersion.findUnique({ where: { id } }); return r ? toVersion(r) : null; },

    async listStories(userId) {
      const rows = await db.storyEntry.findMany({ where: { userId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
      return rows.map((r): StoryEntry => ({ id: r.id, userId: r.userId, topic: r.topic, text: r.body, sourceProjectId: ((r.meta ?? {}) as Json).sourceProjectId as string | undefined, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }));
    },
    async upsertStory(s) {
      await db.storyEntry.upsert({
        where: { userId_topic: { userId: s.userId, topic: s.topic } },
        create: { id: s.id, userId: s.userId, topic: s.topic, body: s.text, meta: s.sourceProjectId ? { sourceProjectId: s.sourceProjectId } : undefined, createdAt: new Date(s.createdAt) },
        update: { body: s.text },
      });
    },
    async deleteStory(userId, id) { await db.storyEntry.deleteMany({ where: { id, userId } }); },

    async saveFolder(f) {
      await db.documentFolder.upsert({
        where: { id: f.id }, update: { name: f.name },
        create: { id: f.id, userId: f.userId, name: f.name, targetType: f.target?.type ?? null, targetId: f.target?.id ?? null, createdAt: new Date(f.createdAt) },
      });
    },
    async listFolders(userId) {
      return (await db.documentFolder.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((r): Folder => ({
        id: r.id, userId: r.userId, name: r.name, createdAt: r.createdAt.toISOString(), target: r.targetType && r.targetId ? { type: r.targetType, id: r.targetId } : null,
      }));
    },

    async saveFile(f) {
      const data = {
        userId: f.userId, documentTypeId: await typeId(f.docType), folderId: f.folderId, projectId: f.projectId, isAiGenerated: f.isAiGenerated, filename: f.name, mimeType: f.mime, sizeBytes: f.sizeBytes, storageKey: f.storageKey, contentHash: f.contentHash || null,
        scanStatus: f.scan, reviewState: f.review, reviewReason: f.reviewReason, extractedText: f.extractedText, wordCount: f.wordCount, language: f.language, deletedAt: dateOf(f.deletedAt),
      };
      await db.documentFile.upsert({ where: { id: f.id }, create: { id: f.id, ...data, createdAt: new Date(f.createdAt) }, update: data });
    },
    async getFile(id) { const r = await db.documentFile.findUnique({ where: { id } }); return r ? toFile(r) : null; },
    async listFiles(userId, o) {
      const rows = await db.documentFile.findMany({ where: { userId, ...(o?.includeDeleted ? {} : { deletedAt: null }) }, orderBy: { createdAt: "asc" } });
      return Promise.all(rows.map(toFile));
    },
    async listSoftDeleted(cutoffIso) {
      const cutoff = new Date(cutoffIso);
      const [p, f] = await Promise.all([db.documentProject.findMany({ where: { deletedAt: { lte: cutoff } } }), db.documentFile.findMany({ where: { deletedAt: { lte: cutoff } } })]);
      return { projects: await Promise.all(p.map(toProject)), files: await Promise.all(f.map(toFile)) };
    },
    async listStalePending(cutoffIso) {
      return Promise.all((await db.documentFile.findMany({ where: { scanStatus: "pending", createdAt: { lte: new Date(cutoffIso) } } })).map(toFile));
    },
    async hardDeleteFile(id) { await db.shareGrant.deleteMany({ where: { fileId: id } }); await db.documentFile.deleteMany({ where: { id } }); },
    async hardDeleteProject(id) {
      // explicit (not relying on ON DELETE CASCADE) so purge is correct on any engine configuration
      await db.shareGrant.deleteMany({ where: { projectId: id } });
      await db.documentVersion.deleteMany({ where: { projectId: id } });
      await db.documentProject.deleteMany({ where: { id } });
    },

    async saveGrant(g) {
      await db.shareGrant.upsert({
        where: { id: g.id }, update: { revokedAt: dateOf(g.revokedAt) },
        create: { id: g.id, ownerId: g.ownerId, advisorId: g.advisorId, projectId: g.projectId, fileId: g.fileId, revokedAt: dateOf(g.revokedAt), createdAt: new Date(g.grantedAt) },
      });
    },
    async listGrants(f) {
      return (await db.shareGrant.findMany({ where: { ...(f.ownerId ? { ownerId: f.ownerId } : {}), ...(f.advisorId ? { advisorId: f.advisorId } : {}) }, orderBy: { createdAt: "asc" } }))
        .map((r): ShareGrant => ({ id: r.id, ownerId: r.ownerId, advisorId: r.advisorId, projectId: r.projectId, fileId: r.fileId, grantedAt: r.createdAt.toISOString(), revokedAt: iso(r.revokedAt) }));
    },

    async saveProposal(p) {
      const status = p.status === "confirmed" ? "accepted" : p.status === "dismissed" ? "rejected" : "pending";
      const patch = { fileId: p.fileId, items: p.items, patch: p.patch } as never;
      await db.profileProposal.upsert({
        where: { id: p.id }, update: { status, patch, decidedAt: status === "pending" ? null : new Date() },
        create: { id: p.id, userId: p.userId, patch, status, createdAt: new Date(p.createdAt) },
      });
    },
    async getProposal(id) {
      const r = await db.profileProposal.findUnique({ where: { id } }); if (!r) return null;
      const j = r.patch as unknown as { fileId: string; items: ProfileProposal["items"]; patch: ProfileProposal["patch"] };
      return { id: r.id, userId: r.userId, fileId: j.fileId, items: j.items, patch: j.patch, status: r.status === "accepted" ? "confirmed" : r.status === "rejected" ? "dismissed" : "pending", createdAt: r.createdAt.toISOString() };
    },

    async listTemplates(filter) {
      const rows = await db.writingTemplate.findMany({ include: { documentType: true }, orderBy: [{ key: "asc" }, { version: "desc" }] });
      const latest = new Map<string, (typeof rows)[number]>();
      for (const r of rows) if (!latest.has(r.key)) latest.set(r.key, r);
      const out = [...latest.values()].map((r): WritingTemplate => {
        const s = (r.schema ?? {}) as { language?: string; archived?: boolean };
        return { id: r.key, docType: r.documentType.slug, title: r.name, language: s.language ?? "en", body: r.defaultContent ?? "", guidance: (r.guidance as string[] | null) ?? [], status: s.archived ? "archived" : r.status === "published" ? "published" : "draft", version: r.version };
      });
      const base = out.length ? out : SEED_TEMPLATES;
      return base.filter((t) => (!filter?.docType || t.docType === filter.docType) && (!filter?.status || t.status === filter.status));
    },
    async saveTemplate(t) {
      const dtId = await typeId(t.docType);
      const data = { documentTypeId: dtId, name: t.title, status: t.status === "published" ? ("published" as const) : ("draft" as const), defaultContent: t.body, guidance: t.guidance as never, schema: { language: t.language, archived: t.status === "archived" } as never };
      await db.writingTemplate.upsert({ where: { key_version: { key: t.id, version: t.version } }, create: { key: t.id, version: t.version, ...data }, update: data });
    },

    async deleteUserData(userId) {
      await db.shareGrant.deleteMany({ where: { ownerId: userId } });
      await db.profileProposal.deleteMany({ where: { userId } });
      await db.storyEntry.deleteMany({ where: { userId } });
      await db.documentFolder.deleteMany({ where: { userId } });
    },

    async listDocumentTypes() {
      const rows = await db.documentType.findMany({ orderBy: { sortOrder: "asc" } });
      if (!rows.length) return DOCUMENT_TYPES;
      return rows.map((r): DocumentTypeDef => ({ key: r.slug, name: r.name, abbreviation: r.abbreviation ?? undefined, instructions: r.instructions ?? "", writable: r.isWritable, uploadable: DOCUMENT_TYPES.find((d) => d.key === r.slug)?.uploadable ?? true }));
    },
    async saveDocumentType(t) {
      await db.documentType.upsert({
        where: { slug: t.key }, update: { name: t.name, abbreviation: t.abbreviation, instructions: t.instructions, isWritable: t.writable },
        create: { slug: t.key, name: t.name, abbreviation: t.abbreviation, instructions: t.instructions, isWritable: t.writable },
      });
    },
  };
}

function toVersion(r: { id: string; projectId: string; version: number; content: string | null; wordCount: number | null; isAiGenerated: boolean; createdAt: Date }): DocumentVersion {
  return { id: r.id, projectId: r.projectId, number: r.version, body: r.content ?? "", wordCount: r.wordCount ?? 0, createdBy: r.isAiGenerated ? "ai" : "student", createdAt: r.createdAt.toISOString() };
}
