import { z } from "zod";
import { IdSchema, InstantSchema, IanaTimeZoneSchema } from "./common";

/** Channels. NOTE: `in_app` (underscore) is canonical across the codebase. */
export const ChannelSchema = z.enum(["email", "in_app", "sms"]);
export type Channel = z.infer<typeof ChannelSchema>;

export const InboxTypeSchema = z.enum(["application", "advisor", "document", "payment", "deadline", "system"]);
export type InboxType = z.infer<typeof InboxTypeSchema>;

export const PrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export type Priority = z.infer<typeof PrioritySchema>;

export const DeliveryStatusSchema = z.enum(["queued", "sent", "delivered", "opened", "clicked", "bounced", "failed"]);
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>;

export const InboxItemSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  type: InboxTypeSchema,
  priority: PrioritySchema,
  title: z.string(),
  body: z.string(),
  actionUrl: z.string().optional(),
  actionLabel: z.string().optional(),
  relatedType: z.string().optional(),
  relatedId: z.string().optional(),
  readAt: InstantSchema.optional(),
  createdAt: InstantSchema,
});
export type InboxItem = z.infer<typeof InboxItemSchema>;

/** What other modules send to `notify`. Idempotent by `idempotencyKey` (user, rule, period). */
export const NotifyEventSchema = z.object({
  userId: IdSchema,
  /** Template/rule key, e.g. "deadline.alert", "edition.next_round_open". */
  key: z.string(),
  subjectRef: z.object({ type: z.string(), id: z.string() }).optional(),
  vars: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
  idempotencyKey: z.string().min(1),
  /** Optional hints; when absent the template decides. */
  category: InboxTypeSchema.optional(),
  priority: PrioritySchema.optional(),
  /** Worth an SMS (paid plans, opted in, verified phone) when the rules allow. */
  smsWorthy: z.boolean().optional(),
});
export type NotifyEvent = z.infer<typeof NotifyEventSchema>;

export const ReminderKindSchema = z.enum([
  "deadline", // offsets from a deadline instant
  "stalled_step",
  "event_date", // student-entered date, e.g. visa interview (LEGACY_PARITY S3)
  "lifecycle", // welcome, verification, profile completion, abandonment, reactivation, recommendations, payment
]);
export type ReminderKind = z.infer<typeof ReminderKindSchema>;

export const ReminderRuleSchema = z.object({
  key: z.string(),
  kind: ReminderKindSchema,
  enabled: z.boolean().default(true),
  /** Days relative to the anchor; negative = before, positive = after (overdue). */
  offsetsDays: z.array(z.number().int()).default([]),
  /** Max sends for lifecycle rules (e.g. profile completion at most 3 times). */
  maxSends: z.number().int().positive().optional(),
  minGapDays: z.number().int().nonnegative().optional(),
  /** Channels the rule may use; the plan's entitlements then decide which actually fire. */
  channels: z.array(ChannelSchema).min(1),
  templateKey: z.string(),
  priority: PrioritySchema.default("normal"),
});
export type ReminderRule = z.infer<typeof ReminderRuleSchema>;

export const NotificationPreferencesSchema = z.object({
  userId: IdSchema,
  email: z.boolean().default(true),
  inApp: z.boolean().default(true),
  /** SMS: opt-in only, verified phone, paid plans. */
  sms: z.object({ optedIn: z.boolean(), verifiedPhone: z.string().optional(), optedOutAt: InstantSchema.optional() }).default({ optedIn: false }),
  quietHours: z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }).default({ start: "21:00", end: "08:00" }),
  timeZone: IanaTimeZoneSchema.optional(),
});
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

export const DeliveryReceiptSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  channel: ChannelSchema,
  eventKey: z.string(),
  idempotencyKey: z.string(),
  status: DeliveryStatusSchema,
  provider: z.string().optional(),
  providerMessageId: z.string().optional(),
  /** Integer micro-USD (SMS is metered). */
  costMicroUsd: z.number().int().nonnegative().default(0),
  fallbackFrom: ChannelSchema.optional(), // sms → email
  error: z.string().optional(),
  scheduledFor: InstantSchema.optional(),
  at: InstantSchema,
});
export type DeliveryReceipt = z.infer<typeof DeliveryReceiptSchema>;
