import type { AnomalyFlag, FieldDiff, ProgramEditionView } from "@/contracts";
import { matchListingToProgram } from "./matching";
import { normaliseUniversity } from "./text";
import type { Program, RawProgram } from "./types";

/**
 * Pasted and uploaded listings are matched against what the catalogue already holds BEFORE a review item is written, so a programme
 * that exists (draft or published) shows as a diff against its edition and is never created twice.
 * Identity = university + normalised name + level (language is compared loosely: "English", "en" and "english" are one language).
 */

export type Intake = { academicYear: number; intakeTerm: "autumn" | "spring" };

/** "Autumn 2027 Period 1" / "Spring 2028" / "HT 2027"; null when the text states no intake. */
export function parseIntake(text: string | undefined): Intake | null {
  const m = /(autumn|fall|spring|ht|vt)\D{0,6}(20\d\d)/i.exec(text ?? "");
  if (!m) return null;
  const t = m[1]!.toLowerCase();
  return { academicYear: Number(m[2]), intakeTerm: t === "spring" || t === "vt" ? "spring" : "autumn" };
}

const lang = (s: string | undefined) => { const t = (s ?? "").trim().toLowerCase(); return !t || t === "english" || t === "en" ? "en" : t.slice(0, 2); };

export interface CatalogIndex {
  programs: Program[];
  editionsByProgram: Map<string, ProgramEditionView[]>;
  byCode: Map<string, ProgramEditionView>;
}

export function buildCatalogIndex(views: ProgramEditionView[]): CatalogIndex {
  const programs = new Map<string, Program>();
  const editionsByProgram = new Map<string, ProgramEditionView[]>();
  const byCode = new Map<string, ProgramEditionView>();
  for (const v of views) {
    if (!programs.has(v.program.id)) {
      programs.set(v.program.id, { id: v.program.id, slug: v.program.slug, name: v.program.name, university: v.university.name, level: v.program.level as Program["level"], language: lang(v.program.language), codeHistory: [] });
    }
    programs.get(v.program.id)!.codeHistory.push(...(v.edition.programCode ? [{ code: v.edition.programCode, admissionPeriod: `${v.edition.intakeTerm}-${v.edition.academicYear}` }] : []));
    (editionsByProgram.get(v.program.id) ?? editionsByProgram.set(v.program.id, []).get(v.program.id)!).push(v);
    if (v.edition.programCode) byCode.set(`${v.edition.academicYear}-${v.edition.intakeTerm}-${v.edition.programCode}`, v);
  }
  return { programs: [...programs.values()], editionsByProgram, byCode };
}

export type Resolution =
  | { kind: "edition"; view: ProgramEditionView }
  | { kind: "new_edition"; programId: string }
  | { kind: "new_program" }
  | { kind: "ambiguous"; programId: string; candidates: { programId: string; score: number }[]; evidence: { field: string; a: string; b: string; note?: string }[] };

export function resolveAgainstCatalog(raw: RawProgram, index: CatalogIndex, fallbackIntake: Intake | null): Resolution {
  const intake = parseIntake(raw.periodLabel) ?? fallbackIntake;
  // 1. the same portal code in the same round is the same edition
  if (raw.programCode && intake) {
    const hit = index.byCode.get(`${intake.academicYear}-${intake.intakeTerm}-${raw.programCode}`);
    if (hit) return { kind: "edition", view: hit };
  }
  // 2. identity: university + level + name (track-aware), language ignored when either side did not say
  const listing = { programCode: raw.programCode, name: raw.name, university: raw.university, level: raw.level, language: lang(raw.language), credits: raw.credits };
  const m = matchListingToProgram(listing, index.programs.map((p) => (raw.language ? p : { ...p, language: lang(raw.language) })));
  if (m.verdict === "same" && m.programId) {
    const eds = index.editionsByProgram.get(m.programId) ?? [];
    const view = intake
      ? eds.find((e) => e.edition.academicYear === intake.academicYear && e.edition.intakeTerm === intake.intakeTerm)
      : [...eds].sort((a, b) => b.edition.academicYear - a.edition.academicYear)[0]; // no intake stated: the newest round is the one being updated
    return view ? { kind: "edition", view } : { kind: "new_edition", programId: m.programId };
  }
  if (m.verdict === "unsure" && m.programId) return { kind: "ambiguous", programId: m.programId, candidates: m.candidates, evidence: m.evidence };
  return { kind: "new_program" };
}

const sek = (minor: number | undefined) => (minor == null ? null : minor / 100);
const near = (a: unknown, b: unknown) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 0.5);

/** What the pasted row says that differs from the stored edition. Only fields the row actually states are compared. */
export function diffAgainstEdition(raw: RawProgram, view: ProgramEditionView): { diffs: FieldDiff[]; anomalies: AnomalyFlag[] } {
  const e = view.edition, diffs: FieldDiff[] = [], anomalies: AnomalyFlag[] = [];
  const push = (path: string, before: unknown, after: unknown, expected = false) => { if (!near(before, after)) diffs.push({ path, before: before ?? null, after, expected }); };
  if (raw.programCode && raw.programCode !== e.programCode) push("programCode", e.programCode || null, raw.programCode, true);
  if (raw.credits != null && view.program.credits != null && raw.credits !== view.program.credits) { push("credits", view.program.credits, raw.credits); anomalies.push("credits_changed"); }
  const total = sek(e.tuition.tuitionTotal?.amountMinor);
  if (raw.totalTuitionSek != null) {
    push("tuition.total", total, raw.totalTuitionSek);
    if (total && Math.abs(raw.totalTuitionSek - total) / total > 0.25) anomalies.push("fee_change_over_25pct");
  }
  if (raw.firstTuitionSek != null) push("tuition.firstInstalment", sek(e.tuition.tuitionFirstInstalment?.amountMinor), raw.firstTuitionSek);
  if (raw.applicationDeadline) {
    const cur = e.deadlines.application?.at;
    const curDay = cur ? cur.slice(0, 10) : null;
    if (curDay !== raw.applicationDeadline) {
      push("deadlines.application", curDay, raw.applicationDeadline, !!curDay && Math.abs((Date.parse(raw.applicationDeadline) - Date.parse(curDay)) / 86_400_000) >= 350 && Math.abs((Date.parse(raw.applicationDeadline) - Date.parse(curDay)) / 86_400_000) <= 380);
      if (curDay && raw.applicationDeadline < curDay) anomalies.push("deadline_earlier");
    }
  }
  // A new source URL alone is not a change: it is attached as evidence when the item is approved.
  return { diffs, anomalies };
}

export const universityKey = (name: string) => normaliseUniversity(name);
