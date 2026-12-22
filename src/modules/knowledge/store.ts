import { KnowledgeEntrySchema, type KnowledgeEntry, type KnowledgeSearchHit } from "@/contracts/knowledge";

const DAY = 86400000;

export interface SearchOptions {
  limit?: number;
  now?: string;
  /** Include drafts (admin preview). Chat only ever cites published entries. */
  includeUnpublished?: boolean;
  tracks?: string[];
  countries?: string[];
  tags?: string[];
}

export interface KnowledgeRepository {
  /** Saved versions of an entry, newest first. */
  versions(id: string): Promise<{ version: number; title: string; body: string; at: string }[]>;
  get(id: string): Promise<KnowledgeEntry | null>;
  put(entry: KnowledgeEntry): Promise<void>;
  list(): Promise<KnowledgeEntry[]>;
}

export class InMemoryKnowledgeRepository implements KnowledgeRepository {
  private m = new Map<string, KnowledgeEntry>();
  private v = new Map<string, Map<number, { version: number; title: string; body: string; at: string }>>();
  async get(id: string) { return this.m.get(id) ?? null; }
  async put(e: KnowledgeEntry) {
    const parsed = KnowledgeEntrySchema.parse(e);
    this.m.set(e.id, parsed);
    const per = this.v.get(e.id) ?? new Map();
    if (!per.has(parsed.version)) per.set(parsed.version, { version: parsed.version, title: parsed.title, body: parsed.body, at: new Date().toISOString() });
    this.v.set(e.id, per);
  }
  async versions(id: string) { return [...(this.v.get(id)?.values() ?? [])].sort((a, b) => b.version - a.version); }
  async list() { return [...this.m.values()]; }
}

export function isStale(e: KnowledgeEntry, nowIso: string): boolean {
  if (!e.lastVerified) return true;
  return Date.parse(nowIso) - Date.parse(e.lastVerified) > e.reverifyAfterDays * DAY;
}

/** Entries that need re-verification (older than their window, never verified, or no source), oldest first. */
export function findStale(entries: KnowledgeEntry[], nowIso: string): { entry: KnowledgeEntry; reason: "never_verified" | "no_source" | "expired"; ageDays: number | null }[] {
  const out: { entry: KnowledgeEntry; reason: "never_verified" | "no_source" | "expired"; ageDays: number | null }[] = [];
  for (const entry of entries) {
    if (entry.status === "archived") continue;
    const ageDays = entry.lastVerified ? Math.floor((Date.parse(nowIso) - Date.parse(entry.lastVerified)) / DAY) : null;
    if (!entry.sourceUrl) out.push({ entry, reason: "no_source", ageDays });
    else if (!entry.lastVerified) out.push({ entry, reason: "never_verified", ageDays });
    else if (isStale(entry, nowIso)) out.push({ entry, reason: "expired", ageDays });
  }
  return out.sort((a, b) => (b.ageDays ?? Infinity) - (a.ageDays ?? Infinity));
}

/* ---------- BM25 ---------- */
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "do", "i", "my", "you", "your", "how", "what", "can", "it", "be", "with", "at", "by", "as"]);
export function tokenize(s: string): string[] {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((t) => t && !STOP.has(t)).map(stem);
}
function stem(t: string): string {
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && t.endsWith("es")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s")) return t.slice(0, -1);
  return t;
}

export class KnowledgeStore {
  constructor(private repo: KnowledgeRepository = new InMemoryKnowledgeRepository()) {}

  getEntry(id: string) { return this.repo.get(id); }
  versions(id: string) { return this.repo.versions(id); }
  put(e: KnowledgeEntry) { return this.repo.put(e); }
  all() { return this.repo.list(); }

  /** Keyword search (BM25 over title ×3, tags ×2, body). Only published entries with source and verified date unless includeUnpublished. */
  async searchKnowledge(query: string, opts: SearchOptions = {}): Promise<KnowledgeSearchHit[]> {
    const now = opts.now ?? new Date().toISOString();
    let docs = (await this.repo.list()).filter((e) => (opts.includeUnpublished ? e.status !== "archived" : e.status === "published" && !!e.sourceUrl && !!e.lastVerified));
    if (opts.tracks?.length) docs = docs.filter((e) => !e.appliesTo.tracks.length || e.appliesTo.tracks.some((t) => opts.tracks!.includes(t)));
    if (opts.countries?.length) docs = docs.filter((e) => !e.appliesTo.countries.length || e.appliesTo.countries.some((c) => opts.countries!.includes(c)));
    if (opts.tags?.length) docs = docs.filter((e) => opts.tags!.every((t) => e.tags.includes(t)));
    const q = [...new Set(tokenize(query))];
    if (!q.length || !docs.length) return [];
    const toks = docs.map((e) => [...tokenize(e.title), ...tokenize(e.title), ...tokenize(e.title), ...e.tags.flatMap(tokenize), ...e.tags.flatMap(tokenize), ...tokenize(e.body)]);
    const avg = toks.reduce((a, t) => a + t.length, 0) / docs.length || 1;
    const df = new Map<string, number>();
    for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
    const k1 = 1.4, b = 0.75;
    const scored = docs.map((e, i) => {
      const tf = new Map<string, number>();
      for (const w of toks[i]) tf.set(w, (tf.get(w) ?? 0) + 1);
      let score = 0;
      for (const w of q) {
        const f = tf.get(w) ?? 0;
        if (!f) continue;
        const n = df.get(w) ?? 0;
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks[i].length) / avg)));
      }
      return { e, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id));
    return scored.slice(0, opts.limit ?? 5).map(({ e, score }) => ({
      entryId: e.id, title: e.title, snippet: snippet(e.body, q), score: Math.round(score * 1000) / 1000,
      sourceUrl: e.sourceUrl ?? "https://invalid.example/unverified", lastVerified: e.lastVerified ?? "1970-01-01T00:00:00Z", stale: isStale(e, now),
    }));
  }
}

function snippet(body: string, q: string[]): string {
  const sentences = body.split(/(?<=[.!?])\s+/);
  const best = sentences.find((s) => q.some((w) => tokenize(s).includes(w))) ?? sentences[0] ?? "";
  return best.length > 240 ? best.slice(0, 237) + "..." : best;
}
