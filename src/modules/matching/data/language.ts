import type { LanguageTest } from "../types";

/**
 * Language-test concordance onto IELTS-equivalent bands. status: UNVERIFIED. Figures are approximate values
 * from public concordance material recalled by the author; they MUST be checked against each publisher's
 * official concordance before `verified` is set. Until then the engine never returns `met` from a conversion
 * (only `unverified`); direct same-test comparison is exact.
 * `leadDays` = typical days to book, sit and receive results (unverified planning assumption).
 */
export const LANGUAGE_TABLE_VERIFIED = false;
export const LANGUAGE_SOURCE_NOTE = "approximate, unverified; confirm against official concordance (IELTS/ETS/Pearson/Duolingo/Cambridge) and universityadmissions.se";
export const SCORE_RANGE: Record<LanguageTest, [number, number]> = {
  IELTS: [0, 9], TOEFL: [0, 120], PTE: [10, 90], Duolingo: [10, 160], Cambridge: [80, 230], SwedishB6: [0, 1],
};
/** Rows: IELTS overall -> minimum score on each other test judged to reach that level. */
const ROWS: { ielts: number; TOEFL: number; PTE: number; Duolingo: number; Cambridge: number }[] = [
  { ielts: 5.5, TOEFL: 46, PTE: 43, Duolingo: 95, Cambridge: 162 },
  { ielts: 6.0, TOEFL: 60, PTE: 50, Duolingo: 105, Cambridge: 169 },
  { ielts: 6.5, TOEFL: 79, PTE: 58, Duolingo: 115, Cambridge: 176 },
  { ielts: 7.0, TOEFL: 94, PTE: 65, Duolingo: 125, Cambridge: 185 },
  { ielts: 7.5, TOEFL: 102, PTE: 73, Duolingo: 130, Cambridge: 191 },
];
export const LEAD_DAYS: Record<LanguageTest, number> = { IELTS: 21, TOEFL: 21, PTE: 14, Duolingo: 7, Cambridge: 35, SwedishB6: 60 };

/** IELTS-equivalent of a score, or null if below the lowest row / test not convertible. */
export function toIeltsEquivalent(test: LanguageTest, score: number): number | null {
  if (test === "IELTS") return score;
  if (test === "SwedishB6") return null;
  let best: number | null = null;
  for (const r of ROWS) if (score >= r[test]) best = r.ielts;
  return best ?? 0;
}
