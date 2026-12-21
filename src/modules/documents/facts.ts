import type { ContextBundle } from "./context";
import { PLACEHOLDER_RE, normalise } from "./text";

const stripPlaceholders = (s: string) => s.replace(PLACEHOLDER_RE, " ");
const sentences = (s: string) => s.match(/[^.!?\n]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
const has = (corpus: string, phrase: string) => normalise(corpus).includes(normalise(phrase));

/** Capitalised organisation names ("University of Lund", "Acme Ltd"). */
const ORG_RE = /\b(?:(?:University|Institute|College|School|Hospital|Foundation|Bank|Ministry|Academy|Laboratory|Council) of(?: the)? [A-Z][\p{L}&-]+(?: [A-Z][\p{L}&-]+){0,3}|[A-Z][\p{L}&-]+(?: [A-Z][\p{L}&-]+){0,3} (?:University|Institute|College|Ltd|Limited|Inc|GmbH|AB|Corporation|Corp|Hospital|Foundation|Bank|Company|Technologies|Labs?))\b/gu;
const PERSON_RE = /\b(?:Professor|Prof\.|Dr\.?|Mr\.?|Ms\.?|Mrs\.?) [A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+)?/gu;
const NUMBER_RE = /(?<![\p{L}\p{N}.])\d{1,4}(?:[.,]\d+)?%?(?![\p{L}\p{N}])/gu;

export interface FactReport { unverifiedProgramFacts: string[]; unsupportedPersonalClaims: string[] }

/** Numbers that are harmless: list markers are not matched because placeholders and the programme corpus are removed first. */
function numbersIn(text: string): string[] { return text.match(NUMBER_RE) ?? []; }

export function verifyProgramFacts(body: string, citations: string[], b: ContextBundle): string[] {
  const out = new Set<string>();
  const text = stripPlaceholders(body);
  const allowed = [b.programmeCorpus, ...b.focusAreas].join("\n");
  for (const c of citations) if (c.trim() && !has(allowed, c)) out.add(c.trim());
  // quoted phrases must come from the programme record or the student's own material
  for (const m of text.matchAll(/["“]([^"”\n]{3,80})["”]/g)) {
    const q = m[1]!.trim();
    if (!has(allowed, q) && !has(b.studentCorpus, q)) out.add(q);
  }
  // numeric programme claims
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(ECTS|credits|hp|högskolepoäng)\b/gi)) {
    const n = Number(m[1]!.replace(",", "."));
    if (b.facts.credits === undefined || n !== b.facts.credits) out.add(m[0]);
  }
  for (const m of text.matchAll(/(\d+)[- ](month|year)s?\b(?!\s*(?:of|experience|in|at|as|working))/gi)) {
    if (/programme|course|master|degree|study/i.test(text.slice(Math.max(0, m.index - 40), m.index + 60))) {
      const months = Number(m[1]) * (m[2]!.toLowerCase() === "year" ? 12 : 1);
      if (b.facts.durationMonths === undefined || months !== b.facts.durationMonths) out.add(m[0]);
    }
  }
  for (const m of text.matchAll(/\b(?:SEK|EUR|USD|kr)\s?([\d][\d ,.]*)/g)) {
    const n = Number(m[1]!.replace(/[ ,]/g, ""));
    if (!b.facts.money.includes(n)) out.add(m[0].trim());
  }
  // organisations that are neither the target, nor in the programme record, nor the student's own material
  for (const m of text.matchAll(ORG_RE)) {
    const org = m[0];
    if (has(allowed, org) || has(b.studentCorpus, org)) continue;
    out.add(org);
  }
  return [...out];
}

/** Other universities/programmes (from the catalogue) named in the draft that are not the target = cross-contamination. */
export function findForeignTargets(body: string, b: ContextBundle, known: { universities: string[]; programmes: string[] }): string[] {
  const text = normalise(stripPlaceholders(body));
  const own = normalise(b.programmeCorpus + " " + b.studentCorpus);
  const out: string[] = [];
  for (const n of [...known.universities, ...known.programmes]) {
    const nn = normalise(n);
    if (nn.length >= 5 && text.includes(nn) && !own.includes(nn)) out.push(n);
  }
  return out;
}

/** Personal claims (numbers, employers, referees) must trace to what the student provided. Programme corpus excluded on purpose for numbers. */
export function findUnsupportedPersonalClaims(body: string, b: ContextBundle): string[] {
  const out = new Set<string>();
  const text = stripPlaceholders(body);
  const student = b.studentCorpus;
  const progNumbers = new Set(numbersIn(b.programmeCorpus));
  const studentNumbers = new Set(numbersIn(student));
  for (const n of numbersIn(text)) {
    if (studentNumbers.has(n) || progNumbers.has(n)) continue;
    if (b.wordLimit && Number(n) === b.wordLimit) continue;
    if (n.length <= 2 && Number(n) <= 12 && !n.endsWith("%")) continue; // "two", list counts, short ordinals written as digits
    out.add(n);
  }
  for (const m of text.matchAll(PERSON_RE)) if (!has(student, m[0]) ) out.add(m[0]);
  for (const m of text.matchAll(ORG_RE)) { if (!has(student, m[0]) && !has(b.programmeCorpus, m[0])) out.add(m[0]); }
  return [...out];
}

export function checkFacts(body: string, citations: string[], b: ContextBundle, known: { universities: string[]; programmes: string[] }): FactReport {
  const foreign = findForeignTargets(body, b, known).map((n) => `${n} (not the target)`);
  return { unverifiedProgramFacts: [...verifyProgramFacts(body, citations, b), ...foreign], unsupportedPersonalClaims: findUnsupportedPersonalClaims(body, b) };
}

/**
 * Repair: sentences containing an unverified fact or unsupported claim are replaced with a visible placeholder.
 * The student sees where something was removed; nothing invented survives.
 */
export function redactUnsupported(body: string, bad: string[]): { body: string; redacted: number } {
  if (!bad.length) return { body, redacted: 0 };
  let redacted = 0;
  const badTerms = bad.map((b) => b.replace(/ \(not the target\)$/, ""));
  const paras = body.split(/\n{2,}/).map((p) => sentences(p).map((s) => {
    const hit = badTerms.some((t) => t && s.replace(PLACEHOLDER_RE, " ").includes(t));
    if (hit) { redacted++; return "[add a detail here that you can support]"; }
    return s;
  }).join(" "));
  return { body: paras.join("\n\n"), redacted };
}

export interface CvConsistencyIssue { issue: string }
/** Years and organisations that appear in one document but not in its partner (CV vs SOP). */
export function checkConsistency(body: string, partners: { label: string; excerpt: string }[]): CvConsistencyIssue[] {
  if (!partners.length) return [];
  const issues: CvConsistencyIssue[] = [];
  const text = stripPlaceholders(body);
  const partnerText = partners.map((p) => p.excerpt).join("\n");
  const years = new Set(text.match(/\b(?:19|20)\d{2}\b/g) ?? []);
  for (const y of years) if (!partnerText.includes(y)) issues.push({ issue: `The year ${y} appears here but not in your ${partners[0]!.label}.` });
  for (const m of text.matchAll(ORG_RE)) if (!has(partnerText, m[0])) issues.push({ issue: `${m[0]} is mentioned here but not in your ${partners[0]!.label}.` });
  return issues;
}

const STOP = new Set(["the", "and", "for", "with", "of", "to", "a", "in", "on", "or", "is", "are", "an", "as", "at", "by", "your", "their", "that", "this"]);
/** Deterministic baseline for "coverage of selection criteria": share of a criterion's content words present in the draft. */
export function criterionCoverage(body: string, criteria: string[]): { criterion: string; addressed: boolean; note?: string }[] {
  const words = new Set(normalise(stripPlaceholders(body)).split(" "));
  return criteria.map((c) => {
    const terms = [...new Set(normalise(c).split(" ").filter((w) => w.length > 3 && !STOP.has(w)))];
    if (!terms.length) return { criterion: c, addressed: false, note: "Cannot assess automatically" };
    const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));
    const hit = terms.filter((t) => [...words].some((w) => w.startsWith(stem(t)))).length;
    const ratio = hit / terms.length;
    return { criterion: c, addressed: ratio >= 0.5, note: ratio >= 0.5 ? undefined : "No clear evidence for this in the draft yet" };
  });
}
