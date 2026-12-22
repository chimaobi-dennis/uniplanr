import { redactLegacyRow } from "../mapping/redact";
import type { Mapped } from "../mapping/enums";
import { addFlags, type LegacyRow, type StepContext, type StepResult } from "../types";
import { checksum, idsChecksum } from "../util";

export type RowOutcome =
  | { kind: "migrate"; entity?: string; data: unknown }
  | { kind: "quarantine"; reason: string }
  | { kind: "skip"; reason: string };

export const newResult = (entity: string, legacyTable: string): StepResult => ({
  entity, legacyTable, read: 0, migrated: 0, unchanged: 0, quarantined: 0, skipped: 0, flags: {}, checksum: "",
});

export function track(result: StepResult, m: Mapped<unknown>) {
  addFlags(result.flags, m);
}

/** Applies one outcome per legacy row and keeps the accounting exact: read = migrated + unchanged + quarantined + skipped. */
export async function applyOutcome(ctx: StepContext, result: StepResult, ids: string[], row: LegacyRow, id: string, out: RowOutcome) {
  result.read++;
  if (out.kind === "quarantine") {
    result.quarantined++;
    await ctx.sink.quarantine(result.entity, id, out.reason, redactLegacyRow(row));
  } else if (out.kind === "skip") {
    result.skipped++;
    result.flags[`skipped:${out.reason}`] = (result.flags[`skipped:${out.reason}`] ?? 0) + 1;
  } else {
    const r = await ctx.sink.upsert(out.entity ?? result.entity, id, checksum(out.data), out.data);
    if (r === "unchanged") result.unchanged++;
    else result.migrated++;
    ids.push(id);
  }
}

export async function runRowStep(
  ctx: StepContext, entity: string, legacyTable: string,
  handle: (row: LegacyRow, result: StepResult) => RowOutcome | Promise<RowOutcome>,
): Promise<StepResult> {
  const result = newResult(entity, legacyTable);
  const ids: string[] = [];
  for await (const row of ctx.source.rows(legacyTable)) {
    const id = String(row.id ?? "");
    if (!id) { result.read++; result.quarantined++; await ctx.sink.quarantine(entity, "?", "missing_id", redactLegacyRow(row)); continue; }
    await applyOutcome(ctx, result, ids, row, id, await handle(row, result));
  }
  result.checksum = idsChecksum(ids);
  return result;
}
