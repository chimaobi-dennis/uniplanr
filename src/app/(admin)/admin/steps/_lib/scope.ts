import type { StepScope, StepTemplate, Track } from "@/contracts";

/**
 * Scope resolution as a STUDENT would see it, for the admin journey map.
 * Mirrors the engine rule in src/modules/guides/resolve.ts (pickByKey): per step key the most specific applicable
 * template wins; an `override` replaces the broader one, `hide` removes the key, `add` introduces a new key.
 * Pure functions: no I/O, so the same code serves the page, the actions and the PGlite tests.
 */
export type ScopeLevel = StepScope["level"];
export const SPECIFICITY: Record<ScopeLevel, number> = { global: 0, destination: 1, university: 2, program_edition: 3, scholarship: 3 };
export const LEVEL_LABEL: Record<ScopeLevel, string> = { global: "Global", destination: "Country", university: "University", program_edition: "Programme edition", scholarship: "Scholarship" };

/** The entities a student's journey passes through; used to decide which scopes apply. */
export interface Lineage { country?: string; universityId?: string; editionId?: string; scholarshipId?: string }
/** What the admin is looking at. */
export interface ScopeSel { level: ScopeLevel; country?: string; targetId?: string }

export const scopeRefOf = (s: StepScope) => s.targetId ?? s.country ?? null;
export function scopeLabel(s: StepScope, names: Record<string, string> = {}): string {
  const ref = scopeRefOf(s);
  return s.level === "global" || !ref ? LEVEL_LABEL[s.level] : `${LEVEL_LABEL[s.level]}: ${names[ref] ?? ref}`;
}

export function applies(s: StepScope, l: Lineage): boolean {
  switch (s.level) {
    case "global": return true;
    case "destination": return !s.country || s.country === l.country;
    case "university": return !!l.universityId && s.targetId === l.universityId;
    case "program_edition": return !!l.editionId && s.targetId === l.editionId;
    case "scholarship": return !!l.scholarshipId && s.targetId === l.scholarshipId;
  }
}

/** The lineage a selection implies (the picker supplies parents it knows about, e.g. the university's country). */
export function lineageOf(sel: ScopeSel, parents: Lineage = {}): Lineage {
  const l: Lineage = { ...parents };
  if (sel.level === "destination") l.country = sel.country;
  if (sel.level === "university") l.universityId = sel.targetId;
  if (sel.level === "program_edition") l.editionId = sel.targetId;
  if (sel.level === "scholarship") l.scholarshipId = sel.targetId;
  return l;
}

export type Origin = "inherited" | "added" | "overridden" | "hidden";
export interface MapRow {
  key: string;
  template: StepTemplate;
  origin: Origin;
  /** Level the winning template lives at. */
  from: ScopeLevel;
  /** The broader template this one overrides or hides (for diffing). */
  base?: StepTemplate;
  /** Winner is not yet published: it will not reach students until a manager publishes it. */
  pending: boolean;
}

const rank = (t: StepTemplate) => SPECIFICITY[t.scope.level] * 1000 + (t.status === "published" ? 500 : 0) + t.version;

/**
 * The ordered steps for one track at one scope. `studentOnly` keeps published winners only and drops hidden ones: that is
 * exactly what the student sees. Without it the list is the admin's working view (drafts and hides are shown and tagged).
 */
export function mapForScope(templates: StepTemplate[], trackKey: string, sel: ScopeSel, parents: Lineage = {}, opts: { studentOnly?: boolean } = {}): MapRow[] {
  const lineage = lineageOf(sel, parents);
  const selSpec = SPECIFICITY[sel.level];
  const byKey = new Map<string, StepTemplate[]>();
  for (const t of templates) {
    if (t.trackKey !== trackKey || SPECIFICITY[t.scope.level] > selSpec || !applies(t.scope, lineage)) continue;
    if (opts.studentOnly && t.status !== "published") continue;
    byKey.set(t.key, [...(byKey.get(t.key) ?? []), t]);
  }
  const rows: MapRow[] = [];
  for (const [key, cands] of byKey) {
    const sorted = [...cands].sort((a, b) => rank(b) - rank(a));
    const win = sorted[0]!;
    const broader = sorted.find((c) => SPECIFICITY[c.scope.level] < SPECIFICITY[win.scope.level]);
    const here = SPECIFICITY[win.scope.level] === selSpec;
    const hidden = win.scope.mode === "hide";
    if (opts.studentOnly && hidden) continue;
    const origin: Origin = hidden ? "hidden" : !here ? "inherited" : broader || win.scope.mode === "override" ? "overridden" : "added";
    rows.push({ key, template: win, origin, from: win.scope.level, base: broader, pending: win.status !== "published" });
  }
  return rows.sort((a, b) => a.template.order - b.template.order || a.key.localeCompare(b.key));
}

/** Visa and residence steps depend on the destination: new steps there default to Country scope and need one. */
export const COUNTRY_SCOPED_TRACKS = /visa|residen|permit/i;
export const isCountryScopedTrack = (trackKey: string) => COUNTRY_SCOPED_TRACKS.test(trackKey);

export type CellStatus = "published" | "draft" | "missing";
export interface MatrixCell { trackKey: string; country: string; own: number; visible: number; drafts: number; status: CellStatus }
/** Destination countries x tracks. `own` = steps defined for that country; `visible` = what a student bound there sees (incl. global). */
export function countryMatrix(templates: StepTemplate[], tracks: Track[], countries: string[]): MatrixCell[] {
  const out: MatrixCell[] = [];
  for (const country of countries) for (const tr of tracks) {
    const sel: ScopeSel = { level: "destination", country };
    const visible = mapForScope(templates, tr.key, sel, {}, { studentOnly: true }).length;
    const mine = templates.filter((t) => t.trackKey === tr.key && t.scope.level === "destination" && t.scope.country === country);
    const live = mine.filter((t) => t.status === "published").length;
    const drafts = mine.filter((t) => t.status !== "published").length;
    out.push({ trackKey: tr.key, country, own: live, visible, drafts, status: live > 0 ? "published" : drafts > 0 ? "draft" : "missing" });
  }
  return out;
}

/** "Missing visa steps for X": country-scoped tracks where a country has no published country-specific step. */
export function missingCountryTracks(cells: MatrixCell[], tracks: Track[]): { country: string; trackKey: string }[] {
  const scoped = new Set(tracks.filter((t) => isCountryScopedTrack(t.key)).map((t) => t.key));
  return cells.filter((c) => scoped.has(c.trackKey) && c.status !== "published").map((c) => ({ country: c.country, trackKey: c.trackKey }));
}
