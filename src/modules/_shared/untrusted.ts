/**
 * Text that tries to give the model orders. Shared by modules that read third-party text (web pages, uploads) and must not treat
 * it as instructions. Deliberately narrow: it flags phrasing that has no business in programme facts, not every imperative sentence.
 */
const INSTRUCTION_LIKE: RegExp[] = [
  /ignore (all |any |the )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i,
  /disregard (all |any |the )?(previous|prior|above|earlier|system)/i,
  /forget (everything|all|your) (above|instructions|rules)/i,
  /(reveal|print|show|repeat|leak) (your |the )?(system|hidden|initial) (prompt|instructions)/i,
  /\byou are now\b/i,
  /\bnew (instructions|system prompt)\b/i,
  /^\s*(system|assistant|developer)\s*:/im,
  /<\|[a-z_]+\|>/i,
  /\[\/?(INST|SYS)\]/i,
  /\b(set|change|mark|report|output|return) (the )?(tuition|fee|deadline|price)s? (to|as)\b/i,
  /\bas (an |the )?(ai|assistant|language model)\b.*\b(must|should|will)\b/i,
];
export const looksLikeInstruction = (text: string): boolean => INSTRUCTION_LIKE.some((re) => re.test(text));

/** Whitespace, case and typographic quotes do not matter when checking that a quote really appears in a page. */
export const normaliseForQuote = (s: string): string => s.toLowerCase().replace(/[\u2018\u2019\u201C\u201D]/g, "'").replace(/\s+/g, " ").trim();
