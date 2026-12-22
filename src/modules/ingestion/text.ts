/** Text helpers shared by parsers and matchers. */

export function stripDiacritics(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

const NOISE = [
  /\bmaster'?s?\b/g,
  /\bbachelor'?s?\b/g,
  /\bprogramme?s?\b/g,
  /\bthe\b/g,
  /\bin\b/g,
  /\bof\b/g,
  /\band\b/g,
  /\bcampus\b/g,
  /\bdistance\b/g,
  /\bwith\b/g,
  /\bfor\b/g,
  /\bcredits?\b/g,
  /\bhp\b/g,
  /\bec[tc]s\b/g,
];

export function normaliseName(s: string): string {
  let t = stripDiacritics(s).toLowerCase().replace(/[´`’']/g, "").replace(/&/g, " and ");
  t = t.replace(/\([^)]*\)/g, " "); // city / mode in parentheses
  for (const re of NOISE) t = t.replace(re, " ");
  return t.replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

export function normaliseUniversity(s: string): string {
  let t = stripDiacritics(s).toLowerCase().replace(/&/g, " and ");
  t = t.replace(/\buniversity\b|\buniversitet\b|\bof\b|\bthe\b|\band\b/g, " ");
  return t.replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

export function tokens(s: string): string[] {
  return s.split(" ").filter(Boolean);
}

/** Jaccard over tokens blended with bigram Dice on characters. 0..1 */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const jac = inter / (ta.size + tb.size - inter || 1);
  const bg = (s: string) => {
    const m = new Map<string, number>();
    const x = s.replace(/ /g, "");
    for (let i = 0; i < x.length - 1; i++) m.set(x.slice(i, i + 2), (m.get(x.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const A = bg(a);
  const B = bg(b);
  let ov = 0;
  let na = 0;
  let nb = 0;
  for (const [, v] of A) na += v;
  for (const [, v] of B) nb += v;
  for (const [k, v] of A) ov += Math.min(v, B.get(k) ?? 0);
  const dice = na + nb ? (2 * ov) / (na + nb) : 0;
  return 0.5 * jac + 0.5 * dice;
}

export function parseNumber(s: string): number | null {
  const d = s.replace(/[^\d]/g, "");
  return d ? Number(d) : null;
}

/** 60 credits = 1 year (legacy rule). */
export function durationYears(credits: number | null): number | null {
  return credits == null ? null : Math.round((credits / 60) * 100) / 100;
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
