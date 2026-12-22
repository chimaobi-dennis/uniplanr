import type { FormField, ProfilePatch } from "@/contracts";

export type Answers = Record<string, unknown>;
export interface ValidationResult { ok: boolean; errors: Record<string, string>; values: Answers }

/** Validates raw answers (from FormData-like strings) against the step's form fields. */
export function validateAnswers(fields: FormField[], raw: Record<string, unknown>): ValidationResult {
  const errors: Record<string, string> = {};
  const values: Answers = {};
  for (const f of fields) {
    const v = raw[f.key];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (f.type === "checkbox" && v === false);
    if (empty) {
      if (f.required) errors[f.key] = `${f.label} is required.`;
      continue;
    }
    switch (f.type) {
      case "number": {
        const n = typeof v === "number" ? v : Number(v);
        if (Number.isNaN(n)) { errors[f.key] = `${f.label} must be a number.`; break; }
        if (f.validation?.min !== undefined && n < f.validation.min) { errors[f.key] = `${f.label} must be at least ${f.validation.min}.`; break; }
        if (f.validation?.max !== undefined && n > f.validation.max) { errors[f.key] = `${f.label} must be at most ${f.validation.max}.`; break; }
        values[f.key] = n; break;
      }
      case "email":
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))) errors[f.key] = `${f.label} must be a valid email.`; else values[f.key] = String(v); break;
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(Date.parse(String(v)))) errors[f.key] = `${f.label} must be a date.`; else values[f.key] = String(v); break;
      case "time":
        if (!/^\d{2}:\d{2}$/.test(String(v))) errors[f.key] = `${f.label} must be a time (HH:MM).`; else values[f.key] = String(v); break;
      case "select":
        if (f.options && !f.options.some((o) => o.value === v)) errors[f.key] = `Choose one of the options for ${f.label}.`; else values[f.key] = String(v); break;
      case "multi_select": {
        const arr = Array.isArray(v) ? v.map(String) : [String(v)];
        if (f.options && arr.some((x) => !f.options!.some((o) => o.value === x))) errors[f.key] = `Invalid choice for ${f.label}.`; else values[f.key] = arr; break;
      }
      case "checkbox": values[f.key] = v === true || v === "on" || v === "true"; break;
      default: {
        const s = String(v);
        if (f.validation?.pattern && !new RegExp(f.validation.pattern).test(s)) { errors[f.key] = `${f.label} has an invalid format.`; break; }
        values[f.key] = s;
      }
    }
  }
  return { ok: Object.keys(errors).length === 0, errors, values };
}

export interface FormWrites {
  profilePatch: ProfilePatch;
  /** Dated events (e.g. visa appointment) assembled from date/time/place/title parts. */
  events: { eventKey: string; date?: string; time?: string; place?: string; title?: string; startsAt?: string }[];
}

const PROFILE_PATH_ALLOW = /^(personal|academic|preferences)\.[A-Za-z.]+$/;

function setPath(obj: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split(".");
  let cur = obj;
  keys.slice(0, -1).forEach((k) => { cur[k] = (cur[k] as Record<string, unknown>) ?? {}; cur = cur[k] as Record<string, unknown>; });
  cur[keys[keys.length - 1]] = value;
}

/** Where answers go: profile paths (allow-listed to the three profile sections) or dated events that drive reminders. */
export function collectWrites(fields: FormField[], values: Answers): FormWrites {
  const patch: Record<string, unknown> = {};
  const events = new Map<string, FormWrites["events"][number]>();
  for (const f of fields) {
    const v = values[f.key];
    if (v === undefined || !f.writesTo) continue;
    if (f.writesTo.kind === "profile") {
      if (PROFILE_PATH_ALLOW.test(f.writesTo.path)) setPath(patch, f.writesTo.path, v);
    } else {
      const e = events.get(f.writesTo.eventKey) ?? { eventKey: f.writesTo.eventKey };
      (e as Record<string, unknown>)[f.writesTo.part] = String(v);
      events.set(f.writesTo.eventKey, e);
    }
  }
  return { profilePatch: patch as ProfilePatch, events: [...events.values()] };
}

/** Combine event date + time in the student's zone into an instant. Returns undefined without a date. */
export function eventInstant(date: string | undefined, time: string | undefined, timeZone: string): string | undefined {
  if (!date) return undefined;
  const t = time ?? "09:00";
  // Find the UTC offset for that wall time by iterating once (handles DST without a date library).
  const guess = new Date(`${date}T${t}:00Z`);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(fmt.formatToParts(guess).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = asUtc - guess.getTime();
  return new Date(guess.getTime() - offset).toISOString();
}
