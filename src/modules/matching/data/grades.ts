import type { GradeScaleId } from "../types";

/**
 * Grade scales. EVERY cross-scale conversion here is `verified: false`: proportional mapping onto 0..1 is a
 * transparent heuristic, NOT an official equivalence. The engine therefore never returns `met`/`unmet` from a
 * cross-scale comparison; it returns `unverified`. Same-scale comparisons are exact and verified.
 * To verify: add `source` (URL + date) per scale and flip `verified` only after expert review.
 */
export interface GradeScale {
  id: GradeScaleId; label: string; min: number; max: number; higherIsBetter: boolean;
  verified: boolean; source: string | null; note: string;
}
export const GRADE_SCALES: Record<GradeScaleId, GradeScale> = {
  pct_100: { id: "pct_100", label: "Percentage 0-100", min: 0, max: 100, higherIsBetter: true, verified: false, source: null, note: "proportional" },
  gpa_4: { id: "gpa_4", label: "US GPA 0-4", min: 0, max: 4, higherIsBetter: true, verified: false, source: null, note: "proportional" },
  cgpa_5_ng: { id: "cgpa_5_ng", label: "Nigerian CGPA 0-5", min: 0, max: 5, higherIsBetter: true, verified: false, source: null, note: "proportional; credential evaluators differ" },
  cgpa_10_in: { id: "cgpa_10_in", label: "Indian CGPA 0-10", min: 0, max: 10, higherIsBetter: true, verified: false, source: null, note: "proportional" },
  de_1_5: { id: "de_1_5", label: "German 1.0 (best) - 5.0", min: 1, max: 5, higherIsBetter: false, verified: false, source: null, note: "linear over 1..4 pass range is a heuristic, not the official modified Bavarian formula" },
  uk_class: { id: "uk_class", label: "UK class (1=First, 2=2:1, 3=2:2, 4=Third)", min: 1, max: 4, higherIsBetter: false, verified: false, source: null, note: "classes mapped to band midpoints 75/65/55/45" },
  se_af: { id: "se_af", label: "ECTS-style A-F coded 5..1 (A=5)", min: 1, max: 5, higherIsBetter: true, verified: false, source: null, note: "proportional" },
};
/** 0..1, higher is better. UK classes use band midpoints. */
export function normalizeGrade(scale: GradeScaleId, value: number): number {
  const s = GRADE_SCALES[scale];
  if (scale === "uk_class") return ({ 1: 0.75, 2: 0.65, 3: 0.55, 4: 0.45 } as Record<number, number>)[Math.round(value)] ?? 0;
  const span = s.max - s.min;
  const r = (value - s.min) / span;
  return Math.min(1, Math.max(0, s.higherIsBetter ? r : 1 - r));
}
/** Same-scale: is `value` at least as good as `minimum`? */
export function meetsSameScale(scale: GradeScaleId, value: number, minimum: number): boolean {
  return GRADE_SCALES[scale].higherIsBetter ? value >= minimum : value <= minimum;
}
