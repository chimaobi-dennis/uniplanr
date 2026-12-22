import type { ProgramEdition, Program, ScholarshipEdition, ScholarshipProgramLink, University, SourceRef } from "@/contracts";

export interface SiRow { university: string; programme: string; code?: string; credits?: number; notes?: string; page?: number }
export type SiMatch =
  | { row: SiRow; kind: "matched"; editionId: string; by: "code" | "name" }
  | { row: SiRow; kind: "ambiguous"; candidates: string[] }
  | { row: SiRow; kind: "not_in_catalogue" };

export const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\b(msc|ma|bsc|master|masters|programme|program|of|in|the)\b/g, " ").replace(/\s+/g, " ").trim();

/** Deterministic matching of SI PDF rows to editions: code first, then university + normalised name (+credits). No row is dropped. */
export function matchSiRows(rows: SiRow[], editions: ProgramEdition[], programs: Map<string, Program>, universities: Map<string, University>): SiMatch[] {
  return rows.map((row): SiMatch => {
    if (row.code) {
      const hit = editions.find((e) => e.programCode.toLowerCase() === row.code!.toLowerCase());
      if (hit) return { row, kind: "matched", editionId: hit.id, by: "code" };
    }
    const cands = editions.filter((e) => {
      const p = programs.get(e.programId);
      const u = p && universities.get(p.universityId);
      if (!p || !u) return false;
      const uniOk = norm(u.name) === norm(row.university) || norm(u.name).includes(norm(row.university)) || norm(row.university).includes(norm(u.name));
      return uniOk && norm(p.name) === norm(row.programme) && (row.credits == null || p.credits == null || p.credits === row.credits);
    });
    if (cands.length === 1) return { row, kind: "matched", editionId: cands[0].id, by: "name" };
    if (cands.length > 1) return { row, kind: "ambiguous", candidates: cands.map((c) => c.id) };
    return { row, kind: "not_in_catalogue" };
  });
}

export interface SiDiff { added: string[]; removed: string[]; unchanged: string[] }
/** Diff of eligible edition ids this cycle vs last cycle. `removed` = "dropped from the list" flags. */
export function diffSiLists(prev: string[], next: string[]): SiDiff {
  const p = new Set(prev), n = new Set(next);
  return { added: [...n].filter((x) => !p.has(x)), removed: [...p].filter((x) => !n.has(x)), unchanged: [...n].filter((x) => p.has(x)) };
}

/** Every link needs a source (the PDF + page). Throws if any row lacks one. */
export function buildSiLinks(scholarshipEditionId: string, editionIds: string[], source: SourceRef): ScholarshipProgramLink[] {
  if (!source.url) throw new Error("SI links need a source");
  return editionIds.map((programEditionId) => ({ scholarshipEditionId, programEditionId, scope: "list" as const, source }));
}

/** Bulk link by university / field / explicit ids (CSV). */
export function selectForBulkLink(
  editions: ProgramEdition[], programs: Map<string, Program>,
  by: { universityId?: string; field?: string; level?: Program["level"]; ids?: string[] },
): string[] {
  return editions.filter((e) => {
    if (by.ids) return by.ids.includes(e.id);
    const p = programs.get(e.programId);
    if (!p) return false;
    return (!by.universityId || p.universityId === by.universityId) && (!by.field || p.field === by.field) && (!by.level || p.level === by.level);
  }).map((e) => e.id);
}

const trigrams = (s: string) => { const t = ` ${norm(s)} `; const out = new Set<string>(); for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3)); return out; };
export function nameSimilarity(a: string, b: string): number {
  const x = trigrams(a), y = trigrams(b);
  if (!x.size || !y.size) return 0;
  let inter = 0; for (const t of x) if (y.has(t)) inter++;
  return (2 * inter) / (x.size + y.size);
}

/** Duplicate candidates (same scheme appearing on several programme pages): by URL or fuzzy name; the admin confirms the merge. */
export function findDuplicateSchemes<T extends { id: string; name: string; url?: string }>(items: T[], threshold = 0.75): [T, T][] {
  const pairs: [T, T][] = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if ((a.url && a.url === b.url) || nameSimilarity(a.name, b.name) >= threshold) pairs.push([a, b]);
  }
  return pairs;
}

/** Expiry: a published scholarship edition whose submission deadline has passed is shown as expired. */
export function isExpired(e: ScholarshipEdition, now: Date): boolean {
  const d = e.requirements.deadlines.submission?.at;
  return !!d && new Date(d).getTime() < now.getTime();
}

/** Publishing gate: needs mode, apply URL (for separate applications), deadline or explicit unknown flag. Returns blocking problems. */
export function publishProblems(e: ScholarshipEdition): string[] {
  const r = e.requirements, out: string[] = [];
  const unknown = new Set(r.unknownFields);
  if (r.applicationMode === "unknown" && !unknown.has("applicationMode")) out.push("Application mode is unknown but not flagged");
  if (r.applicationMode === "separate_application" && !r.applyUrl && !unknown.has("applyUrl")) out.push("Apply URL missing");
  if (!r.deadlines.submission && r.deadlines.relationToAdmission === "unknown" && !unknown.has("deadlines")) out.push("No deadline and relation to admission not set");
  if (!e.sources.length) out.push("No source");
  for (const p of r.essayPrompts) if (!p.source && !p.prompt) out.push("Essay prompt without text");
  return out;
}

export function diffRequirements(a: ScholarshipEdition["requirements"], b: ScholarshipEdition["requirements"]): { path: string; before: unknown; after: unknown }[] {
  const out: { path: string; before: unknown; after: unknown }[] = [];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof typeof a>;
  for (const k of keys) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push({ path: String(k), before: a[k], after: b[k] });
  return out;
}
