import type { Deadline } from "@/contracts";

const DAY = 86_400_000;

/** "15 Jan 2027, 23:59" rendered in the given IANA zone. */
export function formatInZone(iso: string, timeZone: string, locale = "en-GB"): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone,
  }).format(new Date(iso));
}

export function tzAbbrev(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZoneName: "short", timeZone }).formatToParts(new Date(iso));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}

export interface DeadlineText {
  /** In the institution's zone (what the portal shows). */
  institution: string;
  /** In the student's zone; null when equal to the institution text. */
  local: string | null;
}

/** Students see both zones (LEGACY_PARITY M9). */
export function describeDeadline(d: Deadline, viewerTimeZone?: string): DeadlineText {
  const institution = `${formatInZone(d.at, d.timeZone)} ${tzAbbrev(d.at, d.timeZone)} (${d.timeZone})`;
  if (!viewerTimeZone || viewerTimeZone === d.timeZone) return { institution, local: null };
  const local = `${formatInZone(d.at, viewerTimeZone)} ${tzAbbrev(d.at, viewerTimeZone)} (${viewerTimeZone})`;
  return { institution, local: local === institution ? null : local };
}

/** Whole days until the instant (negative = past). Floors toward the future so "due in 0 days" means today. */
export function daysUntil(iso: string, now: Date | string): number {
  return Math.floor((new Date(iso).getTime() - new Date(now).getTime()) / DAY);
}

export function relativeDue(iso: string, now: Date | string): string {
  const d = daysUntil(iso, now);
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} overdue`;
  if (d === 0) return "due today";
  if (d === 1) return "due tomorrow";
  return `in ${d} days`;
}
