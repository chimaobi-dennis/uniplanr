import type { KnowledgeApi } from "./api";
import { fixtureKnowledge } from "./fixtures";
import type { KnowledgeEntry } from "@/contracts";

const stale = (e: KnowledgeEntry, now: Date) => !e.lastVerified || now.getTime() - new Date(e.lastVerified).getTime() > e.reverifyAfterDays * 86_400_000;

export function createKnowledgeFake(seed: KnowledgeEntry[] = fixtureKnowledge): KnowledgeApi {
  const store = new Map(seed.map((e) => [e.id, e]));
  const history = new Map<string, Map<number, { version: number; title: string; body: string; at: string }>>();
  const record = (e: KnowledgeEntry) => { const m = history.get(e.id) ?? new Map(); if (!m.has(e.version)) m.set(e.version, { version: e.version, title: e.title, body: e.body, at: new Date().toISOString() }); history.set(e.id, m); };
  seed.forEach(record);
  return {
    async searchKnowledge(query, opts) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return [...store.values()].filter((e) => e.status === "published" && e.sourceUrl && e.lastVerified)
        .map((e) => ({ e, score: words.filter((w) => (e.title + " " + e.body + " " + e.tags.join(" ")).toLowerCase().includes(w)).length }))
        .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, opts?.limit ?? 5)
        .map(({ e, score }) => ({ entryId: e.id, title: e.title, snippet: e.body.slice(0, 200), score, sourceUrl: e.sourceUrl!, lastVerified: e.lastVerified!, stale: stale(e, new Date()) }));
    },
    async listEntries(f) { return [...store.values()].filter((e) => !f?.status || e.status === f.status); },
    async getEntry(id) { return store.get(id) ?? null; },
    async upsertEntry(e) { store.set(e.id, e); record(e); return e; },
    async listVersions(id) { return [...(history.get(id)?.values() ?? [])].sort((a, b) => b.version - a.version); },
    async publishEntry(id) { const e = store.get(id); if (!e) throw new Error("not found"); const p = { ...e, status: "published" as const }; store.set(id, p); return p; },
    async listStale(now) { const n = now ? new Date(now) : new Date(); return [...store.values()].filter((e) => e.status === "published" && stale(e, n)); },
  };
}
