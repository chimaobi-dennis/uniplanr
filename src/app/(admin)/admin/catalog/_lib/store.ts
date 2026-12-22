import type { KnowledgeEntry } from "@/contracts";
import { randomUUID } from "node:crypto";

export interface UniFile { id: string; universityId: string; name: string; kind: "logo" | "cover" | "document"; url: string }
export interface DocumentTypeRow { key: string; label: string; wordLimit?: number; pageLimit?: number; aiAssistance: "allowed" | "forbidden" | "unspecified"; template?: string }
export interface BlogPost { id: string; slug: string; title: string; body: string; category: string; status: "draft" | "scheduled" | "published"; publishAt?: string; imageUrl?: string; checks: string[] }

/**
 * Admin-side state for things that have NO catalogue table yet (university files, knowledge version history, document types,
 * writing templates, blog posts). The catalogue itself (universities, programmes, editions, periods, scholarships) lives in
 * `@/modules/catalog` (Prisma in real mode). Replace these with WS-A repositories as they land (status Asks).
 */
export interface CatalogAdminStore {
  files: UniFile[];
  knowledgeIds: Set<string>;
  knowledgeVersions: Map<string, KnowledgeEntry[]>;
  documentTypes: Map<string, DocumentTypeRow>;
  writingTemplates: Map<string, { key: string; title: string; body: string; documentType: string }>;
  posts: Map<string, BlogPost>;
  nextId(prefix: string): string;
}

export function createStore(): CatalogAdminStore {
  const store: CatalogAdminStore = {
    files: [],
    knowledgeIds: new Set(),
    knowledgeVersions: new Map(),
    documentTypes: new Map([
      ["sop", { key: "sop", label: "Statement of purpose", wordLimit: 600, aiAssistance: "allowed" as const }],
      ["cv", { key: "cv", label: "CV", pageLimit: 2, aiAssistance: "allowed" as const }],
    ]),
    writingTemplates: new Map(),
    posts: new Map(),
    nextId: () => randomUUID(),
  };
  return store;
}

const g = globalThis as unknown as { __j2Store?: CatalogAdminStore };
export function getStore(): CatalogAdminStore {
  return (g.__j2Store ??= createStore());
}
export function resetStore(): CatalogAdminStore {
  return (g.__j2Store = createStore());
}
