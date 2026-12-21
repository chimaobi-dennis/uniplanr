/**
 * Client-side mirror of the module's measuring rules (src/modules/documents/text.ts + limits.ts) for the live meter.
 * The server remains the authority (limits are enforced on draft, revise, check and export); a parity test keeps these in sync.
 */
export const PLACEHOLDER_RE = /\[[^\[\]\n]{2,120}\]/g;
export const countWords = (t: string) => (t.replace(PLACEHOLDER_RE, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? []).length;
export const placeholdersIn = (t: string) => [...new Set(t.match(PLACEHOLDER_RE) ?? [])];
export const paragraphsOf = (t: string) => t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
export function liveLimit(body: string, wordLimit?: number, pageLimit?: number) {
  const words = countWords(body); const pages = Math.max(1, Math.ceil(words / 500));
  const lim = wordLimit && pageLimit ? Math.min(wordLimit, pageLimit * 500) : wordLimit ?? (pageLimit ? pageLimit * 500 : undefined);
  const within = !lim || (words <= lim && (!pageLimit || pages <= pageLimit));
  const ratio = lim ? words / lim : null;
  return { words, pagesEstimated: pages, wordLimit, pageLimit, usedRatio: ratio, within, over: within || !lim ? 0 : Math.max(0, words - lim), state: !lim ? "no_limit" as const : !within ? "over" as const : (ratio ?? 0) >= 0.9 ? "near" as const : "ok" as const };
}
