import type { Deadline, Money } from "@/contracts";

/** "15 Jan 2027, 23:59 (Europe/Stockholm)": students see the instant in the institution's zone (M9). */
export function formatDeadline(d: Deadline, locale = "en-GB"): string {
  const text = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: d.timeZone }).format(new Date(d.at));
  return `${text} (${d.timeZone})`;
}

export function formatDate(iso: string, timeZone: string, locale = "en-GB"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(new Date(iso));
}

export function formatMoney(m: Money, locale = "en-GB"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: m.currency, maximumFractionDigits: 0 }).format(m.amountMinor / 100);
}

export function formatDuration(months?: number): string | undefined {
  if (!months) return undefined;
  if (months % 12 === 0) return `${months / 12} year${months === 12 ? "" : "s"}`;
  return `${months} months`;
}

/** "computer_science" -> "Computer science". */
export function humanize(key: string): string {
  const s = key.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const LEVEL_LABEL: Record<string, string> = { secondary: "Secondary", bachelor: "Bachelor's", master: "Master's", phd: "PhD", other: "Other" };
export const PACE_LABEL: Record<string, string> = { full_time: "Full-time", part_time: "Part-time" };
export const TERM_LABEL: Record<string, string> = { autumn: "Autumn", spring: "Spring" };
export const STATUS_LABEL: Record<string, string> = {
  open: "Applications open", expected: "Next round expected", closed: "Applications closed", archived: "Past round",
};
export const TEST_LABEL: Record<string, string> = {
  ielts_academic: "IELTS Academic", toefl_ibt: "TOEFL iBT", pte_academic: "PTE Academic", cambridge_c1: "Cambridge C1",
  cambridge_c2: "Cambridge C2", duolingo: "Duolingo", swedish_english_6: "Swedish English 6", none: "No test",
};
export const DOC_LABEL = (type: string): string => humanize(type).replace(/^Sop$/, "Statement of purpose").replace(/^Cv$/, "CV");

/** University.slug is optional in the contract until publish; derive one from the name as a fallback. */
export function universitySlug(u: { name: string; slug?: string }): string {
  return u.slug ?? u.name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
