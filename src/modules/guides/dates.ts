import type { Deadline } from "./types";

/** Wall-clock parts of an instant in an IANA time zone. */
export interface LocalParts { y: number; mo: number; d: number; h: number; mi: number; s: number }

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try { fmt(tz); return true; } catch { return false; }
}

export function localParts(ms: number, tz: string): LocalParts {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, mo: o.month, d: o.day, h: o.hour, mi: o.minute, s: o.second };
}

/** Offset (ms) of tz from UTC at the given instant. */
function offsetAt(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/**
 * Convert a wall-clock time in tz to an instant. For a time skipped by a DST jump
 * (spring forward) the result is the first valid instant after the gap; for an
 * ambiguous time (fall back) the earlier occurrence is used.
 */
export function zonedToInstant(p: LocalParts, tz: string): number {
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s ?? 0);
  // try both neighbouring offsets, keep the ones whose round-trip matches
  const guesses = [asUtc - offsetAt(asUtc, tz)];
  guesses.push(asUtc - offsetAt(guesses[0], tz));
  guesses.push(asUtc - offsetAt(asUtc - 86400000, tz), asUtc - offsetAt(asUtc + 86400000, tz));
  const valid = [...new Set(guesses)].filter((g) => {
    const l = localParts(g, tz);
    return l.y === p.y && l.mo === p.mo && l.d === p.d && l.h === p.h && l.mi === p.mi;
  });
  if (valid.length) return Math.min(...valid);
  // gap: shift forward by the gap size
  const before = asUtc - offsetAt(asUtc - 86400000, tz);
  const after = asUtc - offsetAt(asUtc + 86400000, tz);
  return Math.max(before, after);
}

/** Add calendar days keeping the same wall-clock time in tz (DST safe). */
export function addCalendarDays(d: Deadline, days: number, timeOfDay?: string): Deadline {
  const ms = Date.parse(d.at);
  const p = localParts(ms, d.timeZone);
  const base = new Date(Date.UTC(p.y, p.mo - 1, p.d + days));
  let h = p.h, mi = p.mi, s = p.s;
  if (timeOfDay) { [h, mi] = timeOfDay.split(":").map(Number); s = 0; }
  const out = zonedToInstant({ y: base.getUTCFullYear(), mo: base.getUTCMonth() + 1, d: base.getUTCDate(), h, mi, s }, d.timeZone);
  return { at: new Date(out).toISOString(), timeZone: d.timeZone };
}

/** Local calendar date (YYYY-MM-DD) of a deadline in its own zone: what the student is told. */
export function localDate(d: Deadline): string {
  const p = localParts(Date.parse(d.at), d.timeZone);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Has the deadline passed at `now`? Boundary instant itself counts as not yet passed. */
export function isPast(d: Deadline, now: Date | string): boolean {
  return Date.parse(typeof now === "string" ? now : now.toISOString()) > Date.parse(d.at);
}

export function daysUntil(d: Deadline, now: Date | string): number {
  const n = Date.parse(typeof now === "string" ? now : now.toISOString());
  return Math.ceil((Date.parse(d.at) - n) / 86400000);
}
