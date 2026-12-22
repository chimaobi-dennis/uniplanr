/**
 * Persistent audit store over Prisma raw SQL (schema `uniplanr`, table `audit_log`; the table blocks row edits and removals by trigger).
 * Structural `Sql` type so this module never imports the generated Prisma client; tests run it on PGlite.
 * Needs columns beyond schema-v2's: actor_ref, prev_hash, hash, kind, ip (requested from WS-A; see SQL_DDL_EXTRA).
 */
import { createHash } from "node:crypto";
import type { AuditFilter, AuditKind, AuditStore, StoredAudit } from "./audit";

export interface Sql {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
}
export interface SqlTx extends Sql { $transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> }

export const SQL_DDL_EXTRA = `
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_ref TEXT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash TEXT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'write';
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip TEXT;`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ipHash = (ip?: string) => (ip ? createHash("sha256").update(ip).digest("hex").slice(0, 32) : null);

interface Row {
  id: bigint | number | string; actor_id: string | null; actor_ref: string | null; action: string; target_type: string | null; target_id: string | null;
  before: unknown; after: unknown; reason: string | null; ip: string | null; created_at: Date | string; prev_hash: string; hash: string; kind: AuditKind;
}
const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());
const toStored = (r: Row): StoredAudit => ({
  id: String(r.id), actorId: r.actor_ref ?? r.actor_id ?? "unknown", action: r.action, target: { type: r.target_type ?? "", id: r.target_id ?? "" },
  before: r.before ?? undefined, after: r.after ?? undefined, reason: r.reason ?? undefined, ip: r.ip ?? undefined, at: iso(r.created_at),
  prevHash: r.prev_hash, hash: r.hash, kind: r.kind,
});
const COLS = `id, actor_id, actor_ref, action, target_type, target_id, before, after, reason, ip, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at, prev_hash, hash, kind`;
// created_at is read as UTC text: the hash covers the exact instant, so it must not depend on the driver's or session's time zone.

export function createSqlAuditStore(db: SqlTx): AuditStore {
  return {
    async append(make) {
      return db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(7001001)");
        const last = await tx.$queryRawUnsafe<{ hash: string | null }[]>("SELECT hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1");
        const row = await make(last[0]?.hash ?? "genesis");
        const actorUuid = UUID.test(row.actorId) ? row.actorId : null;
        const res = await tx.$queryRawUnsafe<{ id: bigint | number | string }[]>(
          `INSERT INTO audit_log (actor_id, actor_ref, action, target_type, target_id, before, after, reason, ip, ip_hash, created_at, prev_hash, hash, kind)
           VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11::timestamptz, $12, $13, $14) RETURNING id`,
          actorUuid, row.actorId, row.action, row.target.type, row.target.id, JSON.stringify(row.before ?? null), JSON.stringify(row.after ?? null),
          row.reason ?? null, row.ip ?? null, ipHash(row.ip), row.at, row.prevHash, row.hash, row.kind);
        return { ...row, id: String(res[0]!.id) };
      });
    },
    async query(f: AuditFilter) {
      const w: string[] = []; const v: unknown[] = [];
      const add = (cond: string, val: unknown) => { v.push(val); w.push(cond.replaceAll("?", `$${v.length}`)); };
      if (f.actorId) add("(actor_ref = ? OR actor_id::text = ?)", f.actorId);
      if (f.action) add("action = ?", f.action);
      if (f.targetType) add("target_type = ?", f.targetType);
      if (f.targetId) add("target_id = ?", f.targetId);
      if (f.from) add("created_at >= ?::timestamptz", f.from);
      if (f.to) add("created_at <= ?::timestamptz", f.to);
      v.push(Math.min(f.limit ?? 100, 1000));
      const rows = await db.$queryRawUnsafe<Row[]>(`SELECT ${COLS} FROM audit_log ${w.length ? `WHERE ${w.join(" AND ")}` : ""} ORDER BY id DESC LIMIT $${v.length}`, ...v);
      return rows.map(toStored);
    },
    async all() {
      const rows = await db.$queryRawUnsafe<Row[]>(`SELECT ${COLS} FROM audit_log WHERE hash IS NOT NULL ORDER BY id ASC`);
      return rows.map(toStored);
    },
  };
}
