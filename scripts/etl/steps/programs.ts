import { mapProgramStatus } from "../mapping/enums";
import { redactLegacyRow } from "../mapping/redact";
import type { EtlStep, LegacyRow } from "../types";
import { checksum, idsChecksum, normaliseName, str, toDate } from "../util";
import { newResult, track } from "./shared";

export interface ProgramGroup {
  key: string;
  rows: LegacyRow[];
  /** true when members disagree on fields that should be identical for one programme */
  uncertain: boolean;
  reasons: string[];
}

/** Collapse legacy duplicates created by yearly code changes: university + normalised name + level. */
export function groupLegacyPrograms(rows: LegacyRow[]): ProgramGroup[] {
  const map = new Map<string, LegacyRow[]>();
  for (const r of rows) {
    const key = [normaliseName(r.university_name), normaliseName(r.course_name), normaliseName(r.level)].join("|");
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  return [...map.entries()].map(([key, members]) => {
    const reasons: string[] = [];
    const distinct = (f: string) => new Set(members.map((m) => normaliseName(m[f])).filter(Boolean)).size > 1;
    if (members.length > 1) {
      if (distinct("duration")) reasons.push("duration_differs");
      if (distinct("city")) reasons.push("city_differs");
    }
    return { key, rows: members, uncertain: reasons.length > 0, reasons };
  });
}

/** programs -> program (stable) + program_edition (one per legacy row). Uncertain groupings emit a review item. */
export const programsStep: EtlStep = {
  name: "programs",
  legacyTable: "programs",
  async run(ctx) {
    const result = newResult("program_edition", "programs");
    const rows: LegacyRow[] = [];
    for await (const r of ctx.source.rows("programs")) rows.push(r);
    const ids: string[] = [];
    for (const g of groupLegacyPrograms(rows)) {
      const first = g.rows[0]!;
      const progLegacyId = String(first.id);
      await ctx.sink.upsert("program", progLegacyId, checksum(g.key), {
        name: str(first, "course_name"), normalisedKey: g.key, university: str(first, "university_name"), level: str(first, "level"),
        legacyIds: g.rows.map((r) => String(r.id)),
      });
      if (g.uncertain) {
        await ctx.sink.upsert("ingestion_review_item", progLegacyId, checksum(g.reasons), { kind: "match_ambiguous", reasons: g.reasons, legacyIds: g.rows.map((r) => String(r.id)) });
        result.flags["uncertain_grouping"] = (result.flags["uncertain_grouping"] ?? 0) + 1;
      }
      for (const r of g.rows) {
        result.read++;
        const id = String(r.id ?? "");
        if (!id || !str(r, "course_name")) {
          result.quarantined++;
          await ctx.sink.quarantine("program_edition", id || "?", "missing_name_or_id", redactLegacyRow(r));
          continue;
        }
        const status = mapProgramStatus(r.status as never);
        track(result, status);
        const code = str(r, "course_code");
        if (!code) result.flags["missing_code"] = (result.flags["missing_code"] ?? 0) + 1;
        const out = await ctx.sink.upsert("program_edition", id, checksum(r), {
          programLegacyId: progLegacyId, programCode: code, reviewStatus: status.value.reviewStatus, editionStatusHint: status.value.editionStatus,
          // legacy dates are plain dates with a separate timezone column: instant + IANA zone are derived in the load step
          startDate: toDate(r.start_date), timezone: str(r, "timezone"), tuition: r.tuition ?? null, currency: str(r, "currency"), lateApplication: Boolean(r.late_app),
          // requirements/JSON blobs are parsed into the typed model by WS-D tooling; unparseable ones are flagged there
          needsRequirementsParse: true,
        });
        if (out === "unchanged") result.unchanged++; else result.migrated++;
        ids.push(id);
      }
    }
    result.checksum = idsChecksum(ids);
    return result;
  },
};
