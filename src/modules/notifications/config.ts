import type { Category, InboxType, Priority } from "./types";

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const MIN_MS = 60_000;

export interface DeliveryLimits {
  perHour: number;
  perDay: number;
}
export interface AlertThresholds {
  /** raise an alert when usage of a limit reaches this fraction */
  limitUsageRatio: number;
  /** raise an alert when failed+bounced share of recent sends exceeds this */
  failureRatio: number;
  /** min sends before the failure ratio is evaluated */
  minSample: number;
}
export const DEFAULT_LIMITS: DeliveryLimits = { perHour: 100, perDay: 1000 };
export const DEFAULT_ALERTS: AlertThresholds = { limitUsageRatio: 0.8, failureRatio: 0.1, minSample: 20 };
export const RETRY = { maxRetries: 3, delayMs: 30 * MIN_MS } as const;
export const DEFAULT_QUIET_HOURS = { startHour: 21, endHour: 8 } as const;
export const INBOX_RETENTION_DAYS = 30;
/** Scheduler tick cadence for deadline monitoring (legacy: 9:00 and 18:00, twice daily). */
export const DEADLINE_TICKS_PER_DAY = 2;

export interface OffsetRuleConfig {
  key: string;
  enabled: boolean;
  /** days relative to the anchor; negative = before the anchor (deadline alerts) */
  offsetsDays: number[];
  templateKey: string;
  category: Category;
  priority: Priority;
  inboxType: InboxType;
  smsWorthy: boolean;
  /** how late (ms) a reminder may still fire; older ones are skipped, not sent stale */
  catchUpMs: number;
}

export interface LifecycleExtra {
  /** profile completion: first send after N days, then every N days, at most max times */
  profileStartDays: number;
  profileEveryDays: number;
  profileMax: number;
  /** recommendations */
  recoMinGapDays: number;
  recoActiveWithinDays: number;
}

export const DEFAULT_LIFECYCLE_EXTRA: LifecycleExtra = {
  profileStartDays: 2,
  profileEveryDays: 3,
  profileMax: 3,
  recoMinGapDays: 14,
  recoActiveWithinDays: 7,
};

const LIFE = 36 * HOUR_MS;
const base = { enabled: true, catchUpMs: LIFE } as const;

/** Legacy cadences (LEGACY_PARITY S20) as defaults. All overridable via email_rule rows. */
export function defaultRules(): Record<string, OffsetRuleConfig> {
  const r: OffsetRuleConfig[] = [
    { ...base, key: "deadline.before", offsetsDays: [-30, -14, -7, -3, -1], templateKey: "deadline_approaching", category: "reminder", priority: "high", inboxType: "deadline", smsWorthy: true, catchUpMs: 12 * HOUR_MS },
    { ...base, key: "deadline.overdue", offsetsDays: [1, 3, 7], templateKey: "deadline_overdue", category: "reminder", priority: "urgent", inboxType: "deadline", smsWorthy: true, catchUpMs: 12 * HOUR_MS },
    { ...base, key: "event.before", offsetsDays: [-7, -3, -1, 0], templateKey: "visa_appointment", category: "reminder", priority: "urgent", inboxType: "application", smsWorthy: true, catchUpMs: 6 * HOUR_MS },
    { ...base, key: "verification", offsetsDays: [1, 2, 3, 4, 5, 6, 7, 8, 9, 14], templateKey: "verify", category: "transactional", priority: "high", inboxType: "system", smsWorthy: false },
    { ...base, key: "welcome", offsetsDays: [1, 3, 7], templateKey: "welcome", category: "marketing", priority: "normal", inboxType: "system", smsWorthy: false },
    { ...base, key: "profile_completion", offsetsDays: [], templateKey: "profile_completion", category: "reminder", priority: "normal", inboxType: "system", smsWorthy: false },
    { ...base, key: "recommendations", offsetsDays: [], templateKey: "recommendations", category: "marketing", priority: "low", inboxType: "application", smsWorthy: false },
    { ...base, key: "abandonment", offsetsDays: [1, 3, 7], templateKey: "abandonment", category: "reminder", priority: "normal", inboxType: "application", smsWorthy: false },
    { ...base, key: "payment", offsetsDays: [2, 5, 10], templateKey: "payment_reminder", category: "transactional", priority: "high", inboxType: "payment", smsWorthy: true },
    { ...base, key: "reactivation", offsetsDays: [14, 30], templateKey: "reactivation", category: "marketing", priority: "low", inboxType: "system", smsWorthy: false },
  ];
  return Object.fromEntries(r.map((x) => [x.key, x]));
}

export interface SmsCountryRoute {
  country: string; // ISO-3166 alpha-2
  dialCode: string; // without +
  provider: string;
  /** cost per segment in micro-USD (placeholder numbers: replace from provider contract) */
  costMicroUsdPerSegment: number;
  /** some countries require a registered sender ID / template */
  senderIdRequired: boolean;
  senderId?: string;
  templateRegistrationRequired: boolean;
  enabled: boolean;
}

/** Launch SMS to a few countries first (REBUILD_PLAN risks). Costs are illustrative config. */
export const DEFAULT_SMS_ROUTES: SmsCountryRoute[] = [
  { country: "NG", dialCode: "234", provider: "fake-a", costMicroUsdPerSegment: 40_000, senderIdRequired: true, senderId: "Uniplanr", templateRegistrationRequired: true, enabled: true },
  { country: "GH", dialCode: "233", provider: "fake-a", costMicroUsdPerSegment: 45_000, senderIdRequired: true, senderId: "Uniplanr", templateRegistrationRequired: false, enabled: true },
  { country: "KE", dialCode: "254", provider: "fake-a", costMicroUsdPerSegment: 30_000, senderIdRequired: false, templateRegistrationRequired: false, enabled: true },
  { country: "IN", dialCode: "91", provider: "fake-b", costMicroUsdPerSegment: 35_000, senderIdRequired: true, senderId: "UNIPLN", templateRegistrationRequired: true, enabled: true },
  { country: "GB", dialCode: "44", provider: "fake-b", costMicroUsdPerSegment: 55_000, senderIdRequired: false, templateRegistrationRequired: false, enabled: true },
  { country: "US", dialCode: "1", provider: "fake-b", costMicroUsdPerSegment: 8_000, senderIdRequired: false, templateRegistrationRequired: false, enabled: true },
  { country: "SE", dialCode: "46", provider: "fake-b", costMicroUsdPerSegment: 60_000, senderIdRequired: false, templateRegistrationRequired: false, enabled: true },
  { country: "PK", dialCode: "92", provider: "fake-a", costMicroUsdPerSegment: 90_000, senderIdRequired: false, templateRegistrationRequired: false, enabled: false },
];
