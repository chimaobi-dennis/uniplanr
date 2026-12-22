/**
 * Append-only audit log (A2). The store interface exposes `append` and reads only: there is no
 * update or delete anywhere, and entries are frozen and hash-chained so tampering is detectable.
 */
import type { AuditEntry } from "@/contracts";

export type AuditInput = Omit<AuditEntry, "id" | "at">;
export type StoredAudit = AuditEntry & { prevHash: string; hash: string; kind: "write" | "sensitive_read" | "denied" };

export interface AuditFilter { actorId?: string; action?: string; targetType?: string; targetId?: string; from?: string; to?: string; limit?: number }

export interface AuditStore {
  append(e: StoredAudit): Promise<void>;
  last(): Promise<StoredAudit | undefined>;
  query(f: AuditFilter): Promise<StoredAudit[]>;
}

export function createMemoryAuditStore(): AuditStore {
  const rows: StoredAudit[] = [];
  return {
    async append(e) { rows.push(Object.freeze({ ...e })); },
    async last() { return rows.at(-1); },
    async query(f) {
      return rows
        .filter((x) => (!f.actorId || x.actorId === f.actorId) && (!f.action || x.action === f.action)
          && (!f.targetType || x.target.type === f.targetType) && (!f.targetId || x.target.id === f.targetId)
          && (!f.from || x.at >= f.from) && (!f.to || x.at <= f.to))
        .slice(-(f.limit ?? 100)).reverse();
    },
  };
}

// Small non-cryptographic-looking? No: use a real digest, but keep it sync-free via async crypto.
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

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
  let seq = 0;
  let chain: Promise<unknown> = Promise.resolve();
  const record = (entry: AuditInput, kind: StoredAudit["kind"] = "write"): Promise<AuditEntry> => {
    // serialise so the hash chain stays linear under concurrency
    const run = chain.then(async () => {
      const prev = (await store.last())?.hash ?? "genesis";
      const base: AuditEntry = { ...entry, before: scrub(entry.before), after: scrub(entry.after), id: `aud_${Date.now().toString(36)}_${++seq}`, at: clock() };
      const hash = await sha256(prev + JSON.stringify(base));
      await store.append({ ...base, prevHash: prev, hash, kind });
      return base;
    });
    chain = run.catch(() => undefined);
    return run;
  };
  return {
    record,
    recordSensitiveRead: (entry: AuditInput) => record(entry, "sensitive_read"),
    recordDenied: (entry: AuditInput) => record(entry, "denied"),
    list: (f?: AuditFilter) => store.query(f ?? {}),
    /** Verifies the hash chain; false means a row was altered or removed. */
    async verify(): Promise<boolean> {
      const rows = (await store.query({ limit: 1_000_000 })).reverse();
      let prev = "genesis";
      for (const r of rows) {
        const { prevHash, hash, kind: _k, ...base } = r;
        void _k;
        if (prevHash !== prev || (await sha256(prev + JSON.stringify(base))) !== hash) return false;
        prev = hash;
      }
      return true;
    },
  };
}
export type AuditWriter = ReturnType<typeof createAuditWriter>;
