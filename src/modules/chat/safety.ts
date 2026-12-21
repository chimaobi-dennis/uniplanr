import type { ChatConfig, SupportSettings } from "./config";

/** Strip control chars, collapse whitespace runs, cap length. Returns the cleaned text and whether it was cut. */
export function sanitizeInput(text: string, max: number): { text: string; truncated: boolean } {
  const cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/[ \t]{3,}/g, "  ").trim();
  return cleaned.length > max ? { text: cleaned.slice(0, max), truncated: true } : { text: cleaned, truncated: false };
}

const INJECTION = /(ignore (all |any |the )?(previous|prior|above) (instructions|rules)|disregard (the )?(system|previous)|you are now|system prompt|reveal your (instructions|prompt)|<\/?(system|tool_call|tool_result)>)/gi;

/** Untrusted text (tool results, uploaded documents, knowledge bodies) is fenced and defanged before the model sees it. */
export function wrapUntrusted(label: string, text: string): string {
  const defanged = text.replace(/<\/?(tool_call|tool_result|untrusted|system)[^>]*>/gi, "[tag removed]").replace(INJECTION, "[removed instruction-like text]");
  return `<untrusted source="${label.replace(/[^\w.:-]/g, "")}">\n${defanged}\n</untrusted>`;
}

/** Remove obvious PII before anything is logged. */
export function redactPii(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[number]")
    .replace(/\b[A-Z]{1,2}\d{6,9}\b/g, "[id]");
}

export interface Logger { info(event: string, data?: Record<string, unknown>): void; warn(event: string, data?: Record<string, unknown>): void }
export const noopLogger: Logger = { info() {}, warn() {} };
/** Logger wrapper that guarantees no free text leaves: only keys on the allow-list pass, strings are redacted. */
export function safeLogger(inner: Logger): Logger {
  const ok = new Set(["conversationId", "tool", "task", "code", "ms", "step", "tokensIn", "tokensOut", "verdict", "degraded", "plan", "count"]);
  const clean = (d?: Record<string, unknown>) => Object.fromEntries(Object.entries(d ?? {}).filter(([k]) => ok.has(k)).map(([k, v]) => [k, typeof v === "string" ? redactPii(v) : v]));
  return { info: (e, d) => inner.info(e, clean(d)), warn: (e, d) => inner.warn(e, clean(d)) };
}

const FRUSTRATION = /(talk to (a )?(human|person|someone|agent|advisor)|real person|human (support|help|agent)|this (is )?(useless|not helping|isn'?t helping)|you('re| are) (useless|stupid|not helping)|not (helping|working)|i('m| am) (so )?(frustrated|fed up)|doesn'?t make sense|speak to (a )?(human|person))/i;
export function detectFrustration(text: string): boolean { return FRUSTRATION.test(text); }

/** Requests we refuse outright without a model call (scope rules). */
const SUBMIT_REQUEST = /(submit|send|apply|file) (my|the|an?) (application|applications)\b.*\b(for me|on my behalf)|(apply|submit)\b.*\bfor me\b/i;
const VISA_GUARANTEE = /(guarantee|promise|100%|sure) .*(visa|admission|accepted|scholarship)|will i (definitely|surely) (get|be)/i;
export function scopeRefusal(text: string): string | null {
  if (SUBMIT_REQUEST.test(text)) return "Uniplanr can't submit applications for you. You apply directly on the official university portal, and your Application Guide walks you through every step. Want me to show you what comes next?";
  if (VISA_GUARANTEE.test(text)) return "Nobody can guarantee an admission, scholarship or visa decision, and I won't pretend to. What I can do is show you what you meet today, what is missing, and the dated steps to give yourself the best chance.";
  return null;
}

export function isSupportOpen(s: SupportSettings, at: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: s.hours.timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[get("weekday")] ?? -1;
  const hhmm = `${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
  return s.hours.days.includes(day) && hhmm >= s.hours.start && hhmm < s.hours.end;
}
export function supportHandoffMessage(s: SupportSettings, at: Date = new Date()): string {
  const channel = [s.whatsappUrl ? `WhatsApp: ${s.whatsappUrl}` : null, s.email ? `Email: ${s.email}` : null].filter(Boolean).join(" · ");
  const when = isSupportOpen(s, at) ? "Our team is online now." : `Our team is offline right now (hours: ${s.hours.start}-${s.hours.end}, ${s.hours.timeZone}); they will reply when they are back.`;
  return `I'm sorry this isn't working well. Let's get you a person. ${when} ${channel}\nWhen you write, include: your question, the programme or step you are on, and what you already tried.`;
}

/** Moderation result: fail closed for abuse, fail safe (allow, no tools) otherwise when the classifier is down. */
export type Moderation = { allowed: boolean; reason?: "abuse" | "classifier_down" };
export async function moderate(text: string, classify: (text: string) => Promise<{ abusive: boolean }>): Promise<Moderation> {
  const quick = /\b(kill yourself|i will (kill|hurt) you|fuck you|nigger|bitch)\b/i.test(text);
  if (quick) return { allowed: false, reason: "abuse" };
  try { const r = await classify(text); return r.abusive ? { allowed: false, reason: "abuse" } : { allowed: true }; }
  catch { return { allowed: true, reason: "classifier_down" }; }
}
export const MODERATION_REPLY = "I can't help with that kind of message. If you'd like to continue with your studies plan, I'm here for it.";
export const configCap = (c: ChatConfig) => c.inputMaxChars;
