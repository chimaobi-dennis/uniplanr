/**
 * Append-only audit log (A2). The store interface exposes `append` and reads only: there is no
 * update or delete anywhere, and entries are frozen and hash-chained so tampering is detectable.
 * The chain hashes a canonical (key-sorted) form that excludes the storage id, so it survives a JSONB round trip.
 */
import type { AuditEntry } from "@/contracts";

export type AuditInput = Omit<AuditEntry, "id" | "at">;
export type AuditKind = "write" | "sensitive_read" | "denied";
export type StoredAudit = AuditEntry & { prevHash: string; hash: string; kind: AuditKind };

export interface AuditFilter { actorId?: string; action?: string; targetType?: string; targetId?: string; from?: string; to?: string; limit?: number }

export interface AuditStore {
  /** Atomically: read the last hash, let `make` build the row from it, insert. Serialised across processes by the store. */
  append(make: (prevHash: string) => StoredAudit | Promise<StoredAudit>): Promise<StoredAudit>;
  /** Newest first. */
  query(f: AuditFilter): Promise<StoredAudit[]>;
  /** Oldest first, for chain verification. */
  all(): Promise<StoredAudit[]>;
}

export function createMemoryAuditStore(): AuditStore {
  const rows: StoredAudit[] = [];
  let lock: Promise<unknown> = Promise.resolve();
  return {
    append(make) {
      const run = lock.then(async () => { const made = await make(rows.at(-1)?.hash ?? "genesis"); const row = Object.freeze({ ...made, id: `aud_${rows.length + 1}` }); rows.push(row); return row; });
      lock = run.catch(() => undefined);
      return run;
    },
    async query(f) {
      return rows
        .filter((x) => (!f.actorId || x.actorId === f.actorId) && (!f.action || x.action === f.action)
          && (!f.targetType || x.target.type === f.targetType) && (!f.targetId || x.target.id === f.targetId)
          && (!f.from || x.at >= f.from) && (!f.to || x.at <= f.to))
        .slice(-(f.limit ?? 100)).reverse();
    },
    async all() { return [...rows]; },
  };
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Deterministic JSON: sorted keys, undefined dropped. */
export function canon(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`;
}
export const hashRow = (prev: string, r: Pick<AuditEntry, "actorId" | "action" | "target" | "before" | "after" | "reason" | "ip" | "at"> & { kind: AuditKind }) =>
  sha256(prev + canon({ actorId: r.actorId, action: r.action, target: r.target, before: r.before ?? null, after: r.after ?? null, reason: r.reason ?? null, ip: r.ip ?? null, at: r.at, kind: r.kind }));

/** Keys whose values must never be written to the log (provider keys, passwords, portal credentials). */
const SECRET_KEY = /(secret|password|passwd|token|api_?key|apikey|credential|authorization|private_?key)/i;
export function scrub(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? "[redacted]" : scrub(v, depth + 1)]));
  }
  return value;
}

export function createAuditWriter(store: AuditStore = createMemoryAuditStore(), clock: () => string = () => new Date().toISOString()) {
  const record = (entry: AuditInput, kind: AuditKind = "write"): Promise<AuditEntry> =>
    store.append(async (prevHash) => {
      const base = { ...entry, before: scrub(entry.before), after: scrub(entry.after), at: clock() };
      const hash = await hashRow(prevHash, { ...base, kind });
      return { ...base, id: "", prevHash, hash, kind };
    });
  return {
    record: record as (entry: AuditInput, kind?: AuditKind) => Promise<AuditEntry>,
    recordSensitiveRead: (entry: AuditInput) => record(entry, "sensitive_read"),
    recordDenied: (entry: AuditInput) => record(entry, "denied"),
    list: (f?: AuditFilter) => store.query(f ?? {}),
    /** Verifies the hash chain; false means a row was altered or removed. */
    async verify(): Promise<boolean> {
      // Retention deletes rows older than 24 months from the start of the chain, so the oldest surviving row anchors it
      // (its own hash is still checked; every later link must match). Removing or altering anything after that fails.
      const rows = await store.all();
      let prev = rows[0]?.prevHash ?? "genesis";
      for (const r of rows) {
        if (r.prevHash !== prev || (await hashRow(prev, r)) !== r.hash) return false;
        prev = r.hash;
      }
      return true;
    },
  };
}
export type AuditWriter = ReturnType<typeof createAuditWriter>;
