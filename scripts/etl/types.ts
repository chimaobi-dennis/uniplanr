import type { Mapped } from "./mapping/enums";

export type LegacyRow = Record<string, unknown>;

/** Reads legacy rows by table name. Implementations: NDJSON export dir (below), later a MySQL reader. */
export interface LegacySource {
  tables(): Promise<string[]>;
  rows(table: string): AsyncIterable<LegacyRow>;
}

/** Where transformed rows go. Dry run uses MemorySink; the Prisma sink needs the real dump (see README). */
export interface Sink {
  /** idempotent: same (entity, legacyId, checksum) twice is a no-op */
  upsert(entity: string, legacyId: string, checksum: string, data: unknown): Promise<"inserted" | "unchanged" | "updated">;
  quarantine(entity: string, legacyId: string, reason: string, redactedPayload: unknown): Promise<void>;
}

export interface StepContext {
  source: LegacySource;
  sink: Sink;
  now: Date;
  /** injected so the ETL never imports crypto internals; plaintext never leaves this call */
  encrypt?: (plaintext: string) => Promise<{ ciphertext: Uint8Array; keyId: string }>;
}

export interface StepResult {
  entity: string;
  legacyTable: string;
  read: number;
  migrated: number;
  unchanged: number;
  quarantined: number;
  skipped: number;
  flags: Record<string, number>;
  /** order-independent checksum over migrated source ids, to compare across re-runs */
  checksum: string;
}

export interface EtlStep {
  name: string;
  legacyTable: string;
  run(ctx: StepContext): Promise<StepResult>;
}

export interface Report {
  mode: "dry-run" | "apply";
  startedAt: string;
  finishedAt: string;
  steps: StepResult[];
  /** 100% of legacy rows must be accounted for: read = migrated + unchanged + quarantined + skipped */
  accounted: boolean;
  totals: { read: number; migrated: number; unchanged: number; quarantined: number; skipped: number };
}

export function addFlags(into: Record<string, number>, m: Mapped<unknown>): void {
  for (const f of m.flags) into[f] = (into[f] ?? 0) + 1;
}
