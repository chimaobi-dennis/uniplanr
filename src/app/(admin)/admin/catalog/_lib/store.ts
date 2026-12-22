import type { KnowledgeEntry } from "@/contracts";
import { randomUUID } from "node:crypto";

export type { BlogPost, UniFile } from "@/modules/catalog";
import { resetContentMemory } from "@/modules/catalog";
export interface DocumentTypeRow { key: string; label: string; wordLimit?: number; pageLimit?: number; aiAssistance: "allowed" | "forbidden" | "unspecified"; template?: string }

/**
 * Admin-side state for things that have NO catalogue table yet (knowledge version history, document types, writing templates).
 * Blog posts and university files persist via `getContentStore()` in `@/modules/catalog`. The catalogue itself (universities, programmes, editions, periods, scholarships) lives in
 * `@/modules/catalog` (Prisma in real mode). Replace these with WS-A repositories as they land (status Asks).
 */
export interface CatalogAdminStore {
  knowledgeIds: Set<string>;
  knowledgeVersions: Map<string, KnowledgeEntry[]>;
  documentTypes: Map<string, DocumentTypeRow>;
  writingTemplates: Map<string, { key: string; title: string; body: string; documentType: string }>;
  nextId(prefix: string): string;
}

export function createStore(): CatalogAdminStore {
  const store: CatalogAdminStore = {
    knowledgeIds: new Set(),
    knowledgeVersions: new Map(),
    documentTypes: new Map([
      ["sop", { key: "sop", label: "Statement of purpose", wordLimit: 600, aiAssistance: "allowed" as const }],
      ["cv", { key: "cv", label: "CV", pageLimit: 2, aiAssistance: "allowed" as const }],
    ]),
    writingTemplates: new Map(),
    nextId: () => randomUUID(),
  };
  return store;
}

const g = globalThis as unknown as { __j2Store?: CatalogAdminStore };
export function getStore(): CatalogAdminStore {
  return (g.__j2Store ??= createStore());
}
export function resetStore(): CatalogAdminStore {
  resetContentMemory();
  return (g.__j2Store = createStore());
}
