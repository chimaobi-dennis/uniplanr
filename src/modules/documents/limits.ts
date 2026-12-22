import type { DocumentRequirement } from "@/contracts";
import { pageEstimate, wordCountWithoutPlaceholders } from "./text";

export interface LimitStatus {
  words: number;
  pagesEstimated: number;
  wordLimit?: number;
  pageLimit?: number;
  /** 0..1+, against the stricter of the limits that exist. */
  usedRatio: number | null;
  within: boolean;
  /** Words (or pages) over; 0 when within. */
  over: number;
  state: "no_limit" | "ok" | "near" | "over";
}

/** Effective word limit: explicit words, else pages × 500 (estimate). Source of truth for meter, checks and AI prompts. */
export function effectiveWordLimit(req: Pick<DocumentRequirement, "wordLimit" | "pageLimit">): number | undefined {
  const fromPages = req.pageLimit ? req.pageLimit * 500 : undefined;
  if (req.wordLimit && fromPages) return Math.min(req.wordLimit, fromPages);
  return req.wordLimit ?? fromPages;
}

export function limitStatus(body: string, req: Pick<DocumentRequirement, "wordLimit" | "pageLimit">): LimitStatus {
  const words = wordCountWithoutPlaceholders(body);
  const pages = pageEstimate(words);
  const lim = effectiveWordLimit(req);
  if (!lim) return { words, pagesEstimated: pages, usedRatio: null, within: true, over: 0, state: "no_limit", wordLimit: req.wordLimit, pageLimit: req.pageLimit };
  const within = words <= lim && (!req.pageLimit || pages <= req.pageLimit);
  const ratio = words / lim;
  return {
    words, pagesEstimated: pages, wordLimit: req.wordLimit, pageLimit: req.pageLimit, usedRatio: ratio, within,
    over: within ? 0 : Math.max(words - lim, 0),
    state: !within ? "over" : ratio >= 0.9 ? "near" : "ok",
  };
}

/** Target the model should aim for: leaves headroom so the first draft complies (T14: 100% compliance). */
export function draftWordTarget(req: Pick<DocumentRequirement, "wordLimit" | "pageLimit">, fallback = 600): number {
  const lim = effectiveWordLimit(req);
  return lim ? Math.max(50, Math.floor(lim * 0.92)) : fallback;
}

/**
 * Hard enforcement: if a generated draft is over the limit, trim whole trailing sentences from the longest
 * paragraphs until compliant. Deterministic; used when the model overshoots after one retry.
 */
export function trimToLimit(body: string, req: Pick<DocumentRequirement, "wordLimit" | "pageLimit">): string {
  const lim = effectiveWordLimit(req);
  if (!lim) return body;
  let text = body;
  for (let guard = 0; guard < 500 && wordCountWithoutPlaceholders(text) > lim; guard++) {
    const paras = text.split(/\n{2,}/);
    let idx = 0;
    paras.forEach((p, i) => { if (wordCountWithoutPlaceholders(p) > wordCountWithoutPlaceholders(paras[idx]!)) idx = i; });
    const sentences = paras[idx]!.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [paras[idx]!];
    if (sentences.length > 1) sentences.pop(); else { paras.splice(idx, 1); text = paras.join("\n\n"); continue; }
    paras[idx] = sentences.join("").trim();
    text = paras.join("\n\n");
  }
  return text.trim();
}
