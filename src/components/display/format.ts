/** Formats an instant in the institution's own time zone, so a deadline never shifts with the viewer. */
export function formatDeadline(at: string, timeZone: string, withTime = true) {
  const d = new Date(at);
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(d);
  if (!withTime) return date;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone, timeZoneName: "short" }).format(d);
  return `${date}, ${time}`;
}

export function daysUntil(at: string, now: Date = new Date()) {
  return Math.ceil((new Date(at).getTime() - now.getTime()) / 86_400_000);
}
