import { AppError } from "@/contracts";
import type { PrismaClient } from "@/generated/prisma/client";
import { isUuid } from "./mappers";
import { globalSingleton } from "./state";

export interface UniFile { id: string; universityId: string; name: string; kind: "logo" | "cover" | "document"; url: string }
export interface BlogPost { id: string; slug: string; title: string; body: string; category: string; status: "draft" | "scheduled" | "published"; publishAt?: string; imageUrl?: string; checks: string[] }

export interface DocumentTypeRow { key: string; label: string; wordLimit?: number; pageLimit?: number; aiAssistance: "allowed" | "forbidden" | "unspecified"; template?: string }
export interface WritingTemplateRow { key: string; title: string; body: string; documentType: string }
const DEFAULT_DOC_TYPES: DocumentTypeRow[] = [
  { key: "sop", label: "Statement of purpose", wordLimit: 600, aiAssistance: "allowed" },
  { key: "cv", label: "CV", pageLimit: 2, aiAssistance: "allowed" },
];

/** Admin content that belongs next to the catalogue: blog posts and university files (links). Persisted in `blog_post` / `file_asset`. */
export interface CatalogContentStore {
  listPosts(): Promise<BlogPost[]>;
  getPost(id: string): Promise<BlogPost | null>;
  savePost(p: BlogPost): Promise<BlogPost>;
  listFiles(universityId: string): Promise<UniFile[]>;
  addFile(f: UniFile): Promise<UniFile>;
  listDocumentTypes(): Promise<DocumentTypeRow[]>;
  saveDocumentType(row: DocumentTypeRow): Promise<DocumentTypeRow>;
  listWritingTemplates(): Promise<WritingTemplateRow[]>;
  saveWritingTemplate(row: WritingTemplateRow): Promise<WritingTemplateRow>;
}

export function createContentMemory(): CatalogContentStore {
  const posts = new Map<string, BlogPost>();
  const files: UniFile[] = [];
  const docTypes = new Map(DEFAULT_DOC_TYPES.map((d) => [d.key, d]));
  const templates = new Map<string, WritingTemplateRow>();
  return {
    async listDocumentTypes() { return [...docTypes.values()]; },
    async saveDocumentType(row) { docTypes.set(row.key, row); return row; },
    async listWritingTemplates() { return [...templates.values()]; },
    async saveWritingTemplate(row) {
      if (!docTypes.has(row.documentType)) throw new AppError("validation_failed", "Unknown document type");
      templates.set(row.key, row); return row;
    },
    async listPosts() { return [...posts.values()]; },
    async getPost(id) { return posts.get(id) ?? null; },
    async savePost(p) { posts.set(p.id, p); return p; },
    async listFiles(universityId) { return files.filter((f) => f.universityId === universityId); },
    async addFile(f) { files.push(f); return f; },
  };
}

const FILE_BUCKET = "link";

export function createContentPrisma(db: PrismaClient): CatalogContentStore {
  type PostRow = Awaited<ReturnType<typeof db.blogPost.findFirstOrThrow>>;
  const toPost = (r: PostRow): BlogPost => ({
    id: r.id, slug: r.slug, title: r.title, body: r.body, category: r.categories[0] ?? "general",
    status: r.status === "published" || r.status === "scheduled" ? r.status : "draft",
    publishAt: r.publishAt?.toISOString(), imageUrl: r.coverImage ?? undefined,
    checks: ((r.seo as { checks?: string[] } | null)?.checks) ?? [],
  });
  return {
    async listDocumentTypes() {
      const rows = await db.documentType.findMany({ orderBy: [{ sortOrder: "asc" }, { slug: "asc" }] });
      return rows.map((r): DocumentTypeRow => ({
        key: r.slug, label: r.name, wordLimit: r.wordLimit ?? undefined, pageLimit: r.pageLimit ?? undefined,
        aiAssistance: r.aiPolicy === "allowed" || r.aiPolicy === "forbidden" ? r.aiPolicy : "unspecified", template: r.templateUrl ?? undefined,
      }));
    },
    async saveDocumentType(row) {
      const aiPolicy = row.aiAssistance === "unspecified" ? "unknown" : row.aiAssistance;
      const data = { name: row.label, aiPolicy, wordLimit: row.wordLimit ?? null, pageLimit: row.pageLimit ?? null, templateUrl: row.template ?? null } as const;
      await db.documentType.upsert({ where: { slug: row.key }, create: { slug: row.key, ...data }, update: data });
      return row;
    },
    async listWritingTemplates() {
      const rows = await db.writingTemplate.findMany({ include: { documentType: { select: { slug: true } } }, orderBy: { key: "asc" } });
      return rows.map((r): WritingTemplateRow => ({ key: r.key, title: r.name, body: r.defaultContent ?? "", documentType: r.documentType.slug }));
    },
    async saveWritingTemplate(row) {
      const type = await db.documentType.findUnique({ where: { slug: row.documentType }, select: { id: true } });
      if (!type) throw new AppError("validation_failed", "Unknown document type");
      const data = { documentTypeId: type.id, name: row.title, defaultContent: row.body, status: "published" } as const;
      await db.writingTemplate.upsert({ where: { key_version: { key: row.key, version: 1 } }, create: { key: row.key, version: 1, ...data }, update: data });
      return row;
    },
    async listPosts() { return (await db.blogPost.findMany({ orderBy: { createdAt: "asc" } })).map(toPost); },
    async getPost(id) { return isUuid(id) ? ((r) => (r ? toPost(r) : null))(await db.blogPost.findUnique({ where: { id } })) : null; },
    async savePost(p) {
      if (!isUuid(p.id)) throw new AppError("validation_failed", "Post id must be a UUID");
      const data = {
        slug: p.slug, title: p.title, body: p.body, categories: [p.category], coverImage: p.imageUrl ?? null, status: p.status,
        publishAt: p.publishAt ? new Date(p.publishAt) : null, publishedAt: p.status === "published" ? new Date() : null, seo: { checks: p.checks },
      };
      try { return toPost(await db.blogPost.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data })); }
      catch (e) {
        if ((e as { code?: string } | null)?.code === "P2002") throw new AppError("conflict", "A post with that slug already exists");
        throw e;
      }
    },
    async listFiles(universityId) {
      if (!isUuid(universityId)) return [];
      const rows = await db.fileAsset.findMany({ where: { ownerType: "university", ownerId: universityId, deletedAt: null, bucket: FILE_BUCKET }, orderBy: { createdAt: "asc" } });
      return rows.map((r) => ({ id: r.id, universityId, name: r.filename, kind: (r.purpose ?? "document") as UniFile["kind"], url: r.storageKey }));
    },
    async addFile(f) {
      if (!isUuid(f.universityId)) throw new AppError("validation_failed", "University id must be a UUID");
      try {
        const r = await db.fileAsset.create({ data: { id: isUuid(f.id) ? f.id : undefined, bucket: FILE_BUCKET, storageKey: f.url, filename: f.name, ownerType: "university", ownerId: f.universityId, purpose: f.kind } });
        return { ...f, id: r.id };
      } catch (e) {
        const code = (e as { code?: string } | null)?.code;
        if (code === "P2002") throw new AppError("conflict", "That file link is already added");
        if (code === "P2003") throw new AppError("validation_failed", "A referenced record does not exist");
        throw e;
      }
    },
  };
}

interface Holder { impl: CatalogContentStore | null; fallback: CatalogContentStore }
const holder = () => globalSingleton<Holder>("catalog.content", () => ({ impl: null, fallback: createContentMemory() }));
/** The configured store (Prisma in real mode with a database), else a process-wide in-memory one. */
export const getContentStore = (): CatalogContentStore => holder().impl ?? holder().fallback;
export function setContentStore(s: CatalogContentStore | null): void { holder().impl = s; }
/** Test seam: empty the in-memory fallback. */
export function resetContentMemory(): void { holder().fallback = createContentMemory(); }
