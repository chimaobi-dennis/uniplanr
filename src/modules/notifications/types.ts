// TODO(contracts): reconcile with src/contracts/notification when WS-0 lands it.
import { z } from "zod";

export const CHANNELS = ["email", "sms", "inapp"] as const;
export const ChannelSchema = z.enum(CHANNELS);
export type Channel = z.infer<typeof ChannelSchema>;

export const InboxTypeSchema = z.enum(["application", "advisor", "document", "payment", "deadline", "system"]);
export type InboxType = z.infer<typeof InboxTypeSchema>;

export const PrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export type Priority = z.infer<typeof PrioritySchema>;

export const DeliveryStatusSchema = z.enum(["queued", "sent", "delivered", "opened", "clicked", "bounced", "failed"]);
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>;

/** transactional can never be fully switched off; reminder = deadline/event nudges; marketing = lifecycle nudges. */
export const CategorySchema = z.enum(["transactional", "reminder", "marketing"]);
export type Category = z.infer<typeof CategorySchema>;

/** Shape of billing.getEntitlements().channels (WS-L). Billing owns smsUsed. */
export interface ChannelEntitlements {
  email: boolean;
  inApp: boolean;
  sms: boolean;
  smsMonthlyCap: number;
  smsUsed: number;
}

export interface QuietHours {
  /** local hour 0-23 when quiet starts (inclusive) */
  startHour: number;
  /** local hour 0-23 when quiet ends (exclusive) */
  endHour: number;
}

export interface UserPrefs {
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
  /** one-click unsubscribe from marketing emails */
  marketingUnsubscribed: boolean;
  quietHours?: QuietHours;
}

export interface PhoneNumber {
  userId: string;
  e164: string;
  country: string;
  verifiedAt?: Date;
  smsOptIn: boolean;
  optedOutAt?: Date;
}

export interface UserContact {
  userId: string;
  email: string;
  name: string;
  locale: string;
  timeZone: string; // IANA
  prefs: UserPrefs;
}

/** Everything the lifecycle rules look at. Supplied by the caller (accounts/analytics). */
export interface UserActivityContext {
  userId: string;
  signedUpAt: Date;
  emailVerified: boolean;
  profileComplete: boolean;
  lastActiveAt?: Date;
  lastProgrammeViewedAt?: Date;
  lastRecommendationAt?: Date;
  /** started an application/checkout and did not finish */
  abandonedAt?: Date;
  /** unpaid invoice outstanding since */
  paymentPendingSince?: Date;
}

/** A deadline (instant + IANA tz) or an event date (visa appointment). TODO(guides): align with WS-F outputs. */
export interface ReminderSubject {
  id: string; // stepId or event id
  userId: string;
  kind: "deadline" | "event";
  title: string;
  at: Date;
  timeZone: string;
  done?: boolean;
  actionUrl?: string;
  place?: string;
}

export type ReminderStatus = "pending" | "sent" | "cancelled" | "skipped";

export interface Reminder {
  id: string;
  userId: string;
  ruleKey: string;
  /** with userId+ruleKey this is the idempotency key */
  periodKey: string;
  subjectId?: string;
  scheduledAt: Date;
  status: ReminderStatus;
  vars: Record<string, string | number>;
  templateKey: string;
  category: Category;
  priority: Priority;
  inboxType: InboxType;
  /** reminders that justify an SMS on Pro/Premium */
  smsWorthy: boolean;
  actionUrl?: string;
  actionLabel?: string;
  relatedType?: string;
  relatedId?: string;
  sentAt?: Date;
}

export interface InboxItem {
  id: string;
  userId: string;
  type: InboxType;
  priority: Priority;
  title: string;
  body: string;
  actionUrl?: string;
  actionLabel?: string;
  relatedType?: string;
  relatedId?: string;
  readAt?: Date;
  createdAt: Date;
  /** idempotency: one inbox item per key */
  dedupeKey?: string;
}

export interface Delivery {
  id: string;
  userId: string;
  reminderId?: string;
  notificationKey: string;
  channel: Exclude<Channel, "inapp">;
  provider: string;
  to: string;
  templateKey: string;
  subject?: string;
  body: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt?: Date;
  providerMessageId?: string;
  costMicroUsd: number;
  country?: string;
  error?: string;
  fallbackFor?: string;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotifyEvent {
  userId: string;
  templateKey: string;
  category: Category;
  vars: Record<string, string | number>;
  idempotencyKey: string;
  priority?: Priority;
  inboxType?: InboxType;
  smsWorthy?: boolean;
  actionUrl?: string;
  actionLabel?: string;
  relatedType?: string;
  relatedId?: string;
}
