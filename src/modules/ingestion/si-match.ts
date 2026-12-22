import { normaliseName, normaliseUniversity, similarity } from "./text";
import type { SiRow } from "./pdf/si-table";

export interface CatalogueEdition {
  editionId: string;
  programCode: string;
  name: string;
  university: string;
  credits: number | null;
}

export type SiMatch =
  | { kind: "matched"; row: SiRow; editionId: string; method: "code" | "name"; confidence: number }
  | { kind: "ambiguous"; row: SiRow; candidates: { editionId: string; score: number }[] }
  | { kind: "not_in_catalogue"; row: SiRow };

export function matchSiRows(rows: SiRow[], editions: CatalogueEdition[]): SiMatch[] {
  return rows.map((row): SiMatch => {
    if (row.programCode) {
      const e = editions.find((x) => x.programCode === row.programCode);
      if (e) return { kind: "matched", row, editionId: e.editionId, method: "code", confidence: 1 };
    }
    const ru = normaliseUniversity(row.university);
    const rn = normaliseName(row.programName);
    const scored = editions
      .filter((e) => normaliseUniversity(e.university) === ru)
      .map((e) => ({ e, score: similarity(rn, normaliseName(e.name)) + (row.credits != null && e.credits === row.credits ? 0.02 : 0) }))
      .sort((a, b) => b.score - a.score);
    const top = scored[0];
    if (!top || top.score < 0.6) return { kind: "not_in_catalogue", row };
    const second = scored[1];
    if (top.score >= 0.9 && (!second || top.score - second.score >= 0.1)) {
      return { kind: "matched", row, editionId: top.e.editionId, method: "name", confidence: Math.min(top.score, 0.99) };
    }
    return { kind: "ambiguous", row, candidates: scored.slice(0, 3).map((s) => ({ editionId: s.e.editionId, score: s.score })) };
  });
}

export interface SiDiff {
  added: string[]; // edition ids newly eligible
  removed: string[]; // eligible last year, absent now ("dropped from the list")
  unchanged: string[];
}

export function diffSiLists(lastYearEditionKeys: string[], thisYearEditionKeys: string[]): SiDiff {
  const a = new Set(lastYearEditionKeys);
  const b = new Set(thisYearEditionKeys);
  return {
    added: [...b].filter((x) => !a.has(x)),
    removed: [...a].filter((x) => !b.has(x)),
    unchanged: [...b].filter((x) => a.has(x)),
  };
}

export interface ProgramLinkDraft {
  editionId: string;
  source: string; // pdf url or hash
  page: number | null;
}

/** Only matched rows become link drafts; they still go through review before publish. */
export function linkDrafts(matches: SiMatch[], source: string): ProgramLinkDraft[] {
  return matches.flatMap((m) => (m.kind === "matched" ? [{ editionId: m.editionId, source, page: m.row.page }] : []));
}
