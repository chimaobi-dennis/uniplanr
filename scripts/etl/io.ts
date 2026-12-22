import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import type { LegacyRow, LegacySource, Sink } from "./types";

/** Reads `<dir>/<table>.ndjson` (one JSON object per line). Exports come from the owner's dump. */
export class NdjsonDirSource implements LegacySource {
  constructor(private readonly dir: string) {}
  async tables(): Promise<string[]> {
    return (await readdir(this.dir)).filter((f) => f.endsWith(".ndjson")).map((f) => f.slice(0, -".ndjson".length));
  }
  async *rows(table: string): AsyncIterable<LegacyRow> {
    const rl = readline.createInterface({ input: createReadStream(path.join(this.dir, `${table}.ndjson`)), crlfDelay: Infinity });
    for await (const line of rl) if (line.trim()) yield JSON.parse(line) as LegacyRow;
  }
}

export class MemorySource implements LegacySource {
  constructor(private readonly data: Record<string, LegacyRow[]>) {}
  async tables() { return Object.keys(this.data); }
  async *rows(table: string) { for (const r of this.data[table] ?? []) yield r; }
}

export interface Quarantined { entity: string; legacyId: string; reason: string; payload: unknown }

export class MemorySink implements Sink {
  readonly rows = new Map<string, { checksum: string; data: unknown }>();
  readonly quarantined: Quarantined[] = [];
  async upsert(entity: string, legacyId: string, checksum: string, data: unknown) {
    const key = `${entity}:${legacyId}`;
    const prev = this.rows.get(key);
    this.rows.set(key, { checksum, data });
    return !prev ? ("inserted" as const) : prev.checksum === checksum ? ("unchanged" as const) : ("updated" as const);
  }
  async quarantine(entity: string, legacyId: string, reason: string, payload: unknown) {
    this.quarantined.push({ entity, legacyId, reason, payload });
  }
  all(entity: string) { return [...this.rows.entries()].filter(([k]) => k.startsWith(`${entity}:`)).map(([, v]) => v.data); }
}
