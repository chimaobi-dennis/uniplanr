import type { Entitlements, NotificationPreferences } from "@/contracts";

export const REMINDER_TYPES = [
  { key: "deadline", label: "Deadlines", help: "Before application, document, payment and reply deadlines." },
  { key: "stalled_step", label: "Stalled steps", help: "A nudge when a step has sat untouched." },
  { key: "event_date", label: "Your appointments", help: "For dates you enter, like a visa interview." },
  { key: "lifecycle", label: "Account and tips", help: "Welcome, profile completion and new rounds." },
] as const;
export type ReminderTypeKey = (typeof REMINDER_TYPES)[number]["key"];
export type ChannelKey = "email" | "in_app" | "sms";
export type ChannelMatrix = Record<ReminderTypeKey, Record<ChannelKey, boolean>>;

export const defaultMatrix = (): ChannelMatrix =>
  Object.fromEntries(REMINDER_TYPES.map((r) => [r.key, { email: true, in_app: true, sms: false }])) as ChannelMatrix;

export interface SmsState { available: boolean; reason: "ok" | "pro_feature" | "needs_phone" | "needs_opt_in"; }
/** SMS is a paid feature: free users see it as a Pro feature with an upgrade link; opt-in and a verified phone are required. */
export function smsState(ent: Pick<Entitlements, "channels">, prefs: Pick<NotificationPreferences, "sms">): SmsState {
  if (!ent.channels.sms) return { available: false, reason: "pro_feature" };
  if (!prefs.sms.verifiedPhone) return { available: false, reason: "needs_phone" };
  if (!prefs.sms.optedIn) return { available: false, reason: "needs_opt_in" };
  return { available: true, reason: "ok" };
}

/** Drops SMS from every row the plan or phone state does not allow (server-side guard for the settings form). */
export function sanitizeMatrix(m: ChannelMatrix, sms: SmsState): ChannelMatrix {
  const out = defaultMatrix();
  for (const r of REMINDER_TYPES) {
    out[r.key] = { email: !!m[r.key]?.email, in_app: !!m[r.key]?.in_app, sms: sms.available && !!m[r.key]?.sms };
  }
  return out;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validateQuietHours(start: string, end: string): string | null {
  if (!HHMM.test(start) || !HHMM.test(end)) return "Use 24-hour times like 21:00.";
  if (start === end) return "Start and end can't be the same time.";
  return null;
}

/** E.164 shape check only; real verification is a code sent by the notifications module. */
export const isE164 = (p: string) => /^\+[1-9]\d{6,14}$/.test(p.replace(/[\s-]/g, ""));
export const normalizePhone = (p: string) => p.replace(/[\s-]/g, "");

export function maskPhone(p: string): string { return p.length <= 4 ? p : `${p.slice(0, 3)}${"•".repeat(Math.max(0, p.length - 5))}${p.slice(-2)}`; }
