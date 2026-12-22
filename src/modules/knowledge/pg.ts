import { KnowledgeEntrySchema, type KnowledgeEntry } from "@/contracts/knowledge";
import type { KnowledgeRepository } from "./store";
import { createHash } from "node:crypto";

/** Minimal SQL port (same shape as guides' SqlDb; duplicated to keep module boundaries). */
export interface KSql {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string, params?: unknown[]): Promise<void>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function knowledgeUuid(id: string): string {
  if (UUID.test(id)) return id;
  const h = createHash("sha1").update(`kb\u0000${id}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const SELECT = `SELECT id::text AS id, slug, title, body, tags, applies_to, region, source_url, last_verified_at, owner_id::text AS owner_id, status::text AS status, version FROM knowledge_entry`;
type Row = Record<string, unknown>;

function fromRow(r: Row): KnowledgeEntry {
  const applies = ((r.applies_to as string[] | null) ?? []);
  const pick = (p: string) => applies.filter((a) => a.startsWith(`${p}:`)).map((a) => a.slice(p.length + 1));
  const reverify = pick("reverify")[0];
  return KnowledgeEntrySchema.parse({
    id: (r.slug as string | null) ?? String(r.id), title: r.title, body: r.body, tags: (r.tags as string[] | null) ?? [],
    appliesTo: { countries: pick("country"), tracks: pick("track"), audiences: pick("audience") },
    sourceUrl: r.source_url ?? undefined, lastVerified: r.last_verified_at ? new Date(r.last_verified_at as string | Date).toISOString() : undefined,
    reverifyAfterDays: reverify ? Number(reverify) : 180, owner: r.owner_id ?? undefined, status: r.status, version: Number(r.version),
  });
}

export class SqlKnowledgeRepository implements KnowledgeRepository {
  constructor(private db: KSql) {}
  async get(id: string) {
    const rows = await this.db.query<Row>(`${SELECT} WHERE id=$1::uuid OR slug=$2`, [knowledgeUuid(id), id]);
    return rows[0] ? fromRow(rows[0]) : null;
  }
  async versions(id: string) {
    const rows = await this.db.query<{ version: number; title: string; body: string; created_at: string | Date }>(
      `SELECT v.version, v.title, v.body, v.created_at FROM knowledge_entry_version v JOIN knowledge_entry e ON e.id = v.entry_id WHERE e.id=$1::uuid OR e.slug=$2 ORDER BY v.version DESC`, [knowledgeUuid(id), id]);
    return rows.map((r) => ({ version: Number(r.version), title: r.title, body: r.body, at: new Date(r.created_at).toISOString() }));
  }
  async list() { return (await this.db.query<Row>(`${SELECT} ORDER BY created_at, title`)).map(fromRow); }
  async put(e: KnowledgeEntry) {
    const entry = KnowledgeEntrySchema.parse(e);
    const uuid = knowledgeUuid(entry.id);
    const slug = UUID.test(entry.id) ? null : entry.id;
    const applies = [...entry.appliesTo.countries.map((c) => `country:${c}`), ...entry.appliesTo.tracks.map((t) => `track:${t}`), ...entry.appliesTo.audiences.map((a) => `audience:${a}`), `reverify:${entry.reverifyAfterDays}`];
    const owner = entry.owner && UUID.test(entry.owner) ? entry.owner : null;
    await this.db.exec(
      `INSERT INTO knowledge_entry (id,slug,title,body,tags,applies_to,unverified,source_url,last_verified_at,owner_id,status,version,updated_at)
       VALUES ($1::uuid,$2,$3,$4,$5::text[],$6::text[],$7,$8,$9::timestamptz,$10::uuid,$11::review_status,$12,now())
       ON CONFLICT (id) DO UPDATE SET slug=EXCLUDED.slug, title=EXCLUDED.title, body=EXCLUDED.body, tags=EXCLUDED.tags, applies_to=EXCLUDED.applies_to, unverified=EXCLUDED.unverified,
         source_url=EXCLUDED.source_url, last_verified_at=EXCLUDED.last_verified_at, owner_id=EXCLUDED.owner_id, status=EXCLUDED.status, version=EXCLUDED.version, updated_at=now()`,
      [uuid, slug, entry.title, entry.body, entry.tags, applies, !entry.lastVerified, entry.sourceUrl ?? null, entry.lastVerified ?? null, owner, entry.status === "archived" ? "draft" : entry.status, entry.version],
    );
    await this.db.exec(`INSERT INTO knowledge_entry_version (id,entry_id,version,title,body) VALUES ($1::uuid,$2::uuid,$3,$4,$5) ON CONFLICT (entry_id,version) DO NOTHING`,
      [knowledgeUuid(`${uuid}:v${entry.version}`), uuid, entry.version, entry.title, entry.body]);
  }
}
