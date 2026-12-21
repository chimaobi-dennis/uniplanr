import { MIN_MS } from "./config";
import type { QuietHours } from "./types";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localParts(d: Date, tz: string) {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(d)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { year: o.year!, month: o.month!, day: o.day!, hour: o.hour!, minute: o.minute! };
}

export function isQuiet(d: Date, tz: string, q: QuietHours): boolean {
  const h = localParts(d, tz).hour;
  return q.startHour === q.endHour ? false : q.startHour < q.endHour ? h >= q.startHour && h < q.endHour : h >= q.startHour || h < q.endHour;
}

/** Earliest time >= d outside quiet hours (15-minute resolution, aligned to the end hour). */
export function nextAllowed(d: Date, tz: string, q: QuietHours): Date {
  if (!isQuiet(d, tz, q)) return d;
  let t = d.getTime();
  const step = 15 * MIN_MS;
  for (let i = 0; i < 24 * 4 + 1; i++) {
    t += step;
    if (!isQuiet(new Date(t), tz, q)) {
      // snap back to the exact boundary minute
      while (!isQuiet(new Date(t - MIN_MS), tz, q) === false) t -= MIN_MS;
      return new Date(t);
    }
  }
  return new Date(t);
}

/** Whole calendar days left until `at`, in the zone of the deadline (never negative). */
export function daysUntil(at: Date, now: Date, tz: string): number {
  const a = localParts(at, tz);
  const n = localParts(now, tz);
  const da = Date.UTC(a.year, a.month - 1, a.day);
  const dn = Date.UTC(n.year, n.month - 1, n.day);
  return Math.round((da - dn) / 86_400_000);
}

export function formatLocal(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "long", timeStyle: "short" }).format(d) + ` (${tz})`;
}

export function isoWeekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
