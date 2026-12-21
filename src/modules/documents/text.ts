export const PLACEHOLDER_RE = /\[[^\[\]\n]{2,120}\]/g;
/** ~words per page for single-spaced 11pt prose; used only for page-limit estimates. */
export const WORDS_PER_PAGE = 500;

export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? []).length;
}
/** Word count that ignores visible placeholders (they are not content the student wrote yet). */
export function wordCountWithoutPlaceholders(text: string): number {
  return wordCount(text.replace(PLACEHOLDER_RE, " "));
}
export function pageEstimate(words: number): number {
  return Math.max(1, Math.ceil(words / WORDS_PER_PAGE));
}
export function findPlaceholders(text: string): string[] {
  return [...new Set(text.match(PLACEHOLDER_RE) ?? [])];
}
export function normalise(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
export function splitParagraphs(text: string): string[] {
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}
const LANG_HINTS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "in", "is", "for", "with"],
  sv: ["och", "att", "det", "som", "för", "med", "jag", "är"],
  fr: ["le", "la", "et", "les", "des", "pour", "est", "une"],
  de: ["und", "der", "die", "das", "ich", "nicht", "mit", "für"],
};
/** Cheap language guess for metadata only (never used for decisions). */
export function detectLanguage(text: string): string | null {
  const words = normalise(text).split(" ");
  if (words.length < 20) return null;
  let best: [string, number] = ["", 0];
  for (const [lang, hints] of Object.entries(LANG_HINTS)) {
    const n = words.filter((w) => hints.includes(w)).length;
    if (n > best[1]) best = [lang, n];
  }
  return best[1] >= 3 ? best[0] : null;
}
