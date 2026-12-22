/**
 * Redaction for anything that leaves the process as a log line or an error report: emails, bearer tokens, JWTs, provider keys,
 * long opaque tokens, phone numbers, and the VALUE of any field whose name says it is a secret. Best effort and deliberately greedy:
 * a log line that lost a harmless number is cheaper than one that leaked a password.
 */
const STRING_PATTERNS: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [token]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, "[jwt]"],
  [/\b(?:sk|pk|rk|whsec|xox[abp]|ghp|gho|AKIA)[-_]?[A-Za-z0-9_-]{10,}\b/g, "[key]"],
  [/\b(?:postgres(?:ql)?|mysql|redis|rediss):\/\/[^\s"']+/gi, "[connection-string]"],
  [/\+?\d[\d\s().-]{7,}\d/g, "[number]"],
  [/\b[A-Za-z0-9_-]{40,}\b/g, "[token]"],
];

/** A field name that means "the value is a secret". Matched on the key, case-insensitive. */
export const SENSITIVE_KEY = /pass(word|wd|phrase)?$|^pass|secret|token|authorization|cookie|api[-_]?key|apikey|dsn|credential|private|otp|^pin$|hash|signature|session|^code$|^email$|phone|^ip$|ssn|passport|card|^cvv$/i;

export function redactString(s: string, max = 2000): string {
  let out = s;
  for (const [re, rep] of STRING_PATTERNS) out = out.replace(re, rep);
  return out.length > max ? `${out.slice(0, max)}…[truncated]` : out;
}

export function redactValue(v: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (v == null || typeof v === "boolean" || typeof v === "number" || typeof v === "bigint") return typeof v === "bigint" ? String(v) : v;
  if (typeof v === "string") return redactString(v);
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Error) {
    const extra = (v as { code?: unknown }).code;
    return { name: v.name, ...(typeof extra === "string" ? { code: extra } : {}), message: redactString(v.message, 500), stack: v.stack ? redactString(v.stack.split("\n").slice(0, 8).join("\n"), 1500) : undefined };
  }
  if (typeof v !== "object") return `[${typeof v}]`;
  if (depth >= 5) return "[depth]";
  if (seen.has(v)) return "[circular]";
  seen.add(v);
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redactValue(x, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 60)) {
    out[k] = SENSITIVE_KEY.test(k) && val != null && val !== "" ? "[redacted]" : redactValue(val, depth + 1, seen);
  }
  return out;
}
