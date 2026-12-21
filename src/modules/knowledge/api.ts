import type { KnowledgeEntry, KnowledgeSearchHit } from "@/contracts";
export interface KnowledgeApi {
  /** Only `published` entries are returned; stale ones carry `stale: true`. */
  searchKnowledge(query: string, opts?: { limit?: number; tags?: string[] }): Promise<KnowledgeSearchHit[]>;
  getEntry(id: string): Promise<KnowledgeEntry | null>;
  upsertEntry(entry: KnowledgeEntry, actorId: string): Promise<KnowledgeEntry>;
  publishEntry(id: string, actorId: string): Promise<KnowledgeEntry>;
  listStale(now?: string): Promise<KnowledgeEntry[]>;
}
