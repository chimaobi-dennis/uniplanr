import type { Edition, ExtractedFacts, FactKey } from "./types";

export interface FieldDiff {
  field: FactKey;
  before: unknown;
  after: unknown;
  kind: "added" | "removed" | "changed";
}

export type AnomalyKind =
  | "fee_change_over_25pct"
  | "deadline_earlier"
  | "requirement_removed"
  | "credits_changed"
  | "duration_changed"
  | "language_score_lowered";

export interface Anomaly {
  kind: AnomalyKind;
  detail: string;
}

const DEEP = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function diffFacts(before: ExtractedFacts, after: ExtractedFacts): FieldDiff[] {
  const out: FieldDiff[] = [];
  for (const key of Object.keys(after) as FactKey[]) {
    const b = before[key]?.value ?? null;
    const a = after[key]?.value ?? null;
    if (DEEP(a, b)) continue;
    out.push({ field: key, before: b, after: a, kind: b == null ? "added" : a == null ? "removed" : "changed" });
  }
  return out;
}

export const FEE_ANOMALY_RATIO = 0.25;

type Dl = { round: string; at: string }[];
type Lt = { test: string; minOverall: number }[];

export function detectAnomalies(diffs: FieldDiff[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const d of diffs) {
    if ((d.field === "tuitionTotal" || d.field === "tuitionFirstInstalment") && typeof d.before === "number" && typeof d.after === "number" && d.before > 0) {
      const r = (d.after - d.before) / d.before;
      if (Math.abs(r) > FEE_ANOMALY_RATIO) out.push({ kind: "fee_change_over_25pct", detail: `${d.field} ${d.before} -> ${d.after} (${(r * 100).toFixed(0)}%)` });
    }
    if (d.field === "deadlines" && Array.isArray(d.before) && Array.isArray(d.after)) {
      // compare month/day of same-round deadlines: a new-year deadline should shift ~1 year, never earlier in the cycle
      const bef = d.before as Dl;
      const aft = d.after as Dl;
      for (const a of aft) {
        const b = bef.find((x) => x.round === a.round);
        if (!b) continue;
        const shifted = new Date(b.at);
        shifted.setUTCFullYear(shifted.getUTCFullYear() + 1);
        if (new Date(a.at).getTime() < shifted.getTime() - 24 * 3600 * 1000 * 1) {
          out.push({ kind: "deadline_earlier", detail: `${a.round}: ${b.at} -> ${a.at} (earlier than last year + 1y)` });
        }
      }
    }
    if (d.field === "credits" && d.before != null && d.after != null) out.push({ kind: "credits_changed", detail: `${d.before} -> ${d.after}` });
    if (d.field === "durationMonths" && d.before != null && d.after != null) out.push({ kind: "duration_changed", detail: `${d.before} -> ${d.after} months` });
    if (d.field === "languageTests" && Array.isArray(d.before)) {
      const bef = d.before as Lt;
      const aft = (Array.isArray(d.after) ? d.after : []) as Lt;
      for (const b of bef) {
        const a = aft.find((x) => x.test === b.test);
        if (a && a.minOverall < b.minOverall) out.push({ kind: "language_score_lowered", detail: `${b.test} ${b.minOverall} -> ${a.minOverall}` });
      }
    }
    if (d.field === "documents" && Array.isArray(d.before)) {
      const bef = d.before as { documentTypeId: string; required: boolean }[];
      const aft = (Array.isArray(d.after) ? d.after : []) as { documentTypeId: string }[];
      for (const b of bef) if (!aft.some((x) => x.documentTypeId === b.documentTypeId)) out.push({ kind: "requirement_removed", detail: `document ${b.documentTypeId} no longer listed` });
    }
    for (const k of ["acceptedFields", "prerequisiteCredits", "languageTests", "selectionCriteria"] as const) {
      if (d.field === k && Array.isArray(d.before) && d.before.length && (!Array.isArray(d.after) || d.after.length < d.before.length)) {
        if (!(k === "languageTests")) out.push({ kind: "requirement_removed", detail: `${k} had ${d.before.length}, now ${Array.isArray(d.after) ? d.after.length : 0}` });
        else if (!Array.isArray(d.after) || d.after.length === 0) out.push({ kind: "requirement_removed", detail: "language test requirement removed" });
      }
    }
  }
  return out;
}

/** "Expected change": code change allowed, dates shifted by ~1 year (+/- 45 days), nothing else changed. */
export function isExpectedChange(diffs: FieldDiff[], anomalies: Anomaly[], codeChanged: boolean, before: ExtractedFacts): boolean {
  if (anomalies.length) return false;
  if (diffs.length === 0) return true;
  for (const d of diffs) {
    if (d.field === "deadlines" || d.field === "startDate" || d.field === "endDate") {
      if (!datesShiftedOneYear(d.before, d.after)) return false;
      continue;
    }
    return false;
  }
  void codeChanged;
  void before;
  return true;
}

export function datesShiftedOneYear(before: unknown, after: unknown): boolean {
  const asList = (v: unknown): string[] | null => {
    if (typeof v === "string") return [v];
    if (Array.isArray(v)) return v.map((x) => (x as { at?: string }).at ?? "");
    return null;
  };
  const b = asList(before);
  const a = asList(after);
  if (!b || !a || b.length !== a.length || b.length === 0) return false;
  return b.every((x, i) => {
    const t0 = Date.parse(x);
    const t1 = Date.parse(a[i]);
    if (Number.isNaN(t0) || Number.isNaN(t1)) return false;
    const days = (t1 - t0) / 86400000;
    return days >= 365 - 45 && days <= 365 + 45;
  });
}

export function summarizeFallback(diffs: FieldDiff[]): string {
  if (!diffs.length) return "No changes";
  return diffs.map((d) => `${d.field} ${d.kind}`).join(", ");
}

export type { Edition };
