import type { ExtractedFacts } from "./types";

export type Severity = "error" | "warning";
export interface ValidationIssue {
  rule: string;
  field: string;
  severity: Severity;
  message: string;
}

const CURRENCIES = new Set(["SEK", "EUR", "USD", "GBP", "NOK", "DKK"]);
const SCORE_RANGES: Record<string, [number, number]> = {
  IELTS: [0, 9],
  TOEFL: [0, 120],
  PTE: [10, 90],
  DUOLINGO: [10, 160],
  CAMBRIDGE: [80, 230],
};

export interface ValidateOpts {
  now: Date;
  /** Codes already used in the same admission period by other editions. */
  existingCodes?: string[];
  programCode?: string;
}

export function validateFacts(f: ExtractedFacts, o: ValidateOpts): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const credits = f.credits.value;
  const months = f.durationMonths.value;
  if (credits != null && months != null) {
    const expected = (credits / 60) * 12; // 60 credits = 1 year
    // Swedish study years run ~10 months; accept 9-12 per 60 credits
    const lo = (credits / 60) * 9 - 1;
    const hi = expected + 1;
    if (months < lo || months > hi) out.push({ rule: "credits_vs_duration", field: "durationMonths", severity: "error", message: `${credits} credits implies ~${expected} months (min ${lo.toFixed(0)}), got ${months}` });
  }
  if (credits != null && (credits <= 0 || credits > 600)) out.push({ rule: "credits_range", field: "credits", severity: "error", message: `credits out of range: ${credits}` });
  for (const d of f.deadlines.value ?? []) {
    const t = Date.parse(d.at);
    if (Number.isNaN(t)) out.push({ rule: "deadline_valid", field: "deadlines", severity: "error", message: `invalid deadline ${d.at}` });
    else if (t < o.now.getTime()) out.push({ rule: "deadline_future", field: "deadlines", severity: "error", message: `deadline ${d.round} is in the past (${d.at})` });
    try {
      new Intl.DateTimeFormat("en", { timeZone: d.timeZone });
    } catch {
      out.push({ rule: "deadline_timezone", field: "deadlines", severity: "error", message: `invalid time zone ${d.timeZone}` });
    }
  }
  const late = f.lateApplication.value;
  if (late) {
    const t = Date.parse(late.at);
    if (Number.isNaN(t)) out.push({ rule: "deadline_valid", field: "lateApplication", severity: "error", message: `invalid late deadline ${late.at}` });
    else if (t < o.now.getTime()) out.push({ rule: "deadline_future", field: "lateApplication", severity: "error", message: `late application deadline is in the past (${late.at})` });
  }
  const fee = f.applicationFee.value;
  if (fee && (fee.amountMinor < 0 || !CURRENCIES.has(fee.currency))) out.push({ rule: "fee_currency", field: "applicationFee", severity: "error", message: `application fee invalid: ${fee.amountMinor} ${fee.currency}` });
  const cur = f.tuitionCurrency.value;
  if ((f.tuitionTotal.value != null || f.tuitionFirstInstalment.value != null) && (!cur || !CURRENCIES.has(cur))) {
    out.push({ rule: "fee_currency", field: "tuitionCurrency", severity: "error", message: `tuition present but currency is ${cur ?? "missing"}` });
  }
  if (f.tuitionTotal.value != null && f.tuitionFirstInstalment.value != null && f.tuitionFirstInstalment.value > f.tuitionTotal.value) {
    out.push({ rule: "fee_order", field: "tuitionFirstInstalment", severity: "error", message: "first instalment exceeds total" });
  }
  for (const t of f.languageTests.value ?? []) {
    const r = SCORE_RANGES[t.test.toUpperCase()];
    if (r && (t.minOverall < r[0] || t.minOverall > r[1])) out.push({ rule: "language_score_range", field: "languageTests", severity: "error", message: `${t.test} ${t.minOverall} outside ${r[0]}-${r[1]}` });
    if (t.minSubscore != null && r && t.minSubscore > t.minOverall && t.test.toUpperCase() === "IELTS") out.push({ rule: "language_subscore", field: "languageTests", severity: "warning", message: "subscore above overall" });
  }
  if (o.programCode && o.existingCodes?.includes(o.programCode)) out.push({ rule: "duplicate_code", field: "programCode", severity: "error", message: `code ${o.programCode} already used this period` });
  return out;
}

export function emptyFacts(): ExtractedFacts {
  const u = { value: null, quote: null, confidence: 0, status: "unknown" as const };
  const mk = () => ({ ...u });
  return {
    credits: mk(), durationMonths: mk(), degreeLevel: mk(), acceptedFields: mk(), minGrade: mk(), languageTests: mk(),
    prerequisiteCredits: mk(), workExperienceMonths: mk(), tuitionCurrency: mk(), tuitionTotal: mk(), tuitionFirstInstalment: mk(),
    deadlines: mk(), lateApplication: mk(), applicationFee: mk(), startDate: mk(), endDate: mk(), selectionCriteria: mk(), documents: mk(),
  };
}
