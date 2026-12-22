<<<<<<< HEAD
import type { KnowledgeEntry } from "@/contracts";
=======
import type { KnowledgeEntry } from "@/contracts/knowledge";
>>>>>>> claude/guides-knowledge-839b5f
import type { KnowledgeApi } from "./api";
import { findStale, KnowledgeStore, type KnowledgeRepository } from "./store";

/** Real implementation over a repository (in-memory now; Prisma-backed repository comes with WS-A merge). */
export function createKnowledgeReal(repo?: KnowledgeRepository, now: () => string = () => new Date().toISOString()): KnowledgeApi {
  const store = new KnowledgeStore(repo);
  return {
    searchKnowledge: (q, o) => store.searchKnowledge(q, { ...o, now: now() }),
    async listEntries(f) { return (await store.all()).filter((e) => !f?.status || e.status === f.status); },
    getEntry: (id) => store.getEntry(id),
    async upsertEntry(entry: KnowledgeEntry) { await store.put(entry); return entry; },
    async publishEntry(id) {
      const e = await store.getEntry(id);
      if (!e) throw new Error(`Unknown entry ${id}`);
      const p: KnowledgeEntry = { ...e, status: "published", version: e.version + 1, };
      if (!p.sourceUrl || !p.lastVerified) throw new Error("Cannot publish without a source URL and a verification date");
      await store.put(p);
      return p;
    },
    async listStale(at = now()) { return findStale(await store.all(), at).map((s) => s.entry); },
  };
}
