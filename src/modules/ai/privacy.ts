/** Best-effort redaction for anything that reaches logs or debug samples. Prompts are never logged by default. */
const PATTERNS: Array<[RegExp, string]> = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/\b(?:sk|pk|key|token)[-_][A-Za-z0-9_-]{12,}\b/gi, "[secret]"],
  [/\+?\d[\d\s().-]{7,}\d/g, "[number]"],
  [/\b(?:passport|ssn|national id)[^\n]{0,24}\b[A-Z0-9]{6,}\b/gi, "[id]"],
];

export function redact(text: string, maxLen = 2000): string {
  let out = text;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out.length > maxLen ? `${out.slice(0, maxLen)}…[truncated]` : out;
}

export interface GatewayLogger {
  info(event: string, fields: Record<string, string | number | boolean | null>): void;
  warn(event: string, fields: Record<string, string | number | boolean | null>): void;
}

export const noopLogger: GatewayLogger = { info() {}, warn() {} };
