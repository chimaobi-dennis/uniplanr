/**
 * Prisma-backed repositories (schema v2, tables reminder, notification, notification_delivery, phone_number,
 * notification_preference, email_template, email_rule, setting). The client is typed structurally so this module
 * never imports `@/generated/prisma` (only src/server/db.ts does).
 *
 * Mapping notes (schema v2 -> module):
 *  - channel enum is `inapp`; the contract says `in_app` (never persisted here: in-app lives in `notification`).
 *  - costMicros (BigInt) holds micro-USD, currency 'USD'.
 *  - reminder template/vars/priority live in `reminder.payload` JSON.
 *  - Columns announced to WS-A and assumed: notification.dedupe_key, notification_delivery.{recipient,subject,body,next_attempt_at,notification_key},
 *    enum values notification_priority.urgent, reminder_status.skipped. Until they exist `COMPAT` maps urgent->high, skipped->cancelled.
 */
import type { NotificationPreferences } from "@/contracts";
import type { OffsetRuleConfig } from "./config";
import { defaultRules } from "./config";
import type { DeliveryFilter, DeliveryStore, InboxFilter, InboxStats, InboxStore, PhoneStore, ReminderStore } from "./stores";
import type { TemplateDef } from "./templates";
import { INBOX_RETENTION_DAYS, DAY_MS } from "./config";
import type { Category, Delivery, DeliveryStatus, InboxRecord, InboxType, PhoneNumber, Priority, Reminder } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
export interface Delegate {
  findMany(a?: Row): Promise<Row[]>;
  findUnique(a: Row): Promise<Row | null>;
  findFirst(a?: Row): Promise<Row | null>;
  create(a: Row): Promise<Row>;
  update(a: Row): Promise<Row>;
  updateMany(a: Row): Promise<{ count: number }>;
  upsert(a: Row): Promise<Row>;
  deleteMany(a?: Row): Promise<{ count: number }>;
}
export interface NotificationsDb {
  reminder: Delegate;
  notification: Delegate;
  notificationDelivery: Delegate;
  phoneNumber: Delegate;
  notificationPreference: Delegate;
  emailTemplate: Delegate;
  emailRule: Delegate;
  setting: Delegate;
}

/** Flip to true once WS-A has added the enum values (see header). */
export const COMPAT = { urgentPriority: false, skippedStatus: false };

const toPriorityDb = (p: Priority) => (p === "urgent" && !COMPAT.urgentPriority ? "high" : p);
const toStatusDb = (s: Reminder["status"]) => (s === "skipped" && !COMPAT.skippedStatus ? "cancelled" : s);
const isUnique = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
const dropUndef = (o: Row) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// ───────────── reminders ─────────────
const toReminder = (r: Row): Reminder => {
  const p = (r.payload ?? {}) as Row;
  return {
    id: r.id, userId: r.userId, ruleKey: r.ruleKey, periodKey: r.periodKey, subjectId: r.subjectId ?? undefined, scheduledAt: r.scheduledAt, status: r.status,
    sentAt: r.sentAt ?? undefined, vars: p.vars ?? {}, templateKey: p.templateKey, category: p.category as Category, priority: (p.priority ?? "normal") as Priority,
    inboxType: (p.inboxType ?? "system") as InboxType, smsWorthy: !!p.smsWorthy, actionUrl: p.actionUrl, actionLabel: p.actionLabel, relatedType: p.relatedType, relatedId: p.relatedId,
  };
};
const payloadOf = (r: Partial<Reminder>): Row => dropUndef({ vars: r.vars, templateKey: r.templateKey, category: r.category, priority: r.priority, inboxType: r.inboxType, smsWorthy: r.smsWorthy, actionUrl: r.actionUrl, actionLabel: r.actionLabel, relatedType: r.relatedType, relatedId: r.relatedId });

export class PrismaReminderStore implements ReminderStore {
  constructor(private db: NotificationsDb) {}
  async insertIfAbsent(r: Omit<Reminder, "id" | "status">): Promise<Reminder | null> {
    try {
      const row = await this.db.reminder.create({ data: { userId: r.userId, ruleKey: r.ruleKey, periodKey: r.periodKey, subjectType: r.subjectId ? "step" : null, subjectId: r.subjectId ?? null, scheduledAt: r.scheduledAt, status: "pending", payload: payloadOf(r) } });
      return toReminder(row);
    } catch (e) {
      if (isUnique(e)) return null;
      throw e;
    }
  }
  async due(now: Date) {
    return (await this.db.reminder.findMany({ where: { status: "pending", scheduledAt: { lte: now } }, orderBy: { scheduledAt: "asc" }, take: 500 })).map(toReminder);
  }
  async get(id: string) {
    const r = await this.db.reminder.findUnique({ where: { id } });
    return r ? toReminder(r) : undefined;
  }
  async list(f: { userId?: string; subjectId?: string; status?: Reminder["status"] } = {}) {
    return (await this.db.reminder.findMany({ where: dropUndef({ userId: f.userId, subjectId: f.subjectId, status: f.status && toStatusDb(f.status) }) })).map(toReminder);
  }
  async update(id: string, patch: Partial<Reminder>) {
    const cur = patch.vars || patch.templateKey ? await this.db.reminder.findUnique({ where: { id } }) : null;
    const data = dropUndef({ scheduledAt: patch.scheduledAt, status: patch.status && toStatusDb(patch.status), sentAt: patch.sentAt, payload: cur ? { ...(cur.payload ?? {}), ...payloadOf(patch) } : undefined });
    if (Object.keys(data).length) await this.db.reminder.update({ where: { id }, data });
  }
}

// ───────────── deliveries ─────────────
const CH = (c: string) => c as Delivery["channel"];
const toDelivery = (r: Row): Delivery => ({
  id: r.id, userId: r.userId, reminderId: r.reminderId ?? undefined, notificationKey: r.notificationKey ?? "", channel: CH(r.channel), provider: r.provider ?? "", to: r.recipient ?? "",
  templateKey: r.templateKey ?? "", subject: r.subject ?? undefined, body: r.body ?? "", status: r.status as DeliveryStatus, attempts: r.attempts, nextAttemptAt: r.nextAttemptAt ?? undefined,
  providerMessageId: r.providerMessageId ?? undefined, costMicroUsd: Number(r.costMicros ?? 0), country: r.country ?? undefined, error: r.error ?? undefined, fallbackFor: r.fallbackOfId ?? undefined,
  sentAt: r.sentAt ?? undefined, createdAt: r.queuedAt, updatedAt: r.deliveredAt ?? r.openedAt ?? r.clickedAt ?? r.failedAt ?? r.sentAt ?? r.queuedAt,
});
const STAMP: Partial<Record<DeliveryStatus, string>> = { sent: "sentAt", delivered: "deliveredAt", opened: "openedAt", clicked: "clickedAt", failed: "failedAt", bounced: "failedAt" };

export class PrismaDeliveryStore implements DeliveryStore {
  constructor(private db: NotificationsDb) {}
  private fk(v?: string) {
    return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null; // fallbackOfId is a uuid FK; notice sms ids in the fake are not
  }
  async insert(d: Omit<Delivery, "id" | "createdAt" | "updatedAt">, now: Date) {
    const row = await this.db.notificationDelivery.create({
      data: { userId: d.userId, reminderId: this.fk(d.reminderId), templateKey: d.templateKey, channel: d.channel, provider: d.provider, status: d.status, attempts: d.attempts, costMicros: BigInt(d.costMicroUsd), currency: "USD", country: d.country ?? null, error: d.error ?? null, fallbackOfId: this.fk(d.fallbackFor), queuedAt: now, recipient: d.to, subject: d.subject ?? null, body: d.body, notificationKey: d.notificationKey, nextAttemptAt: d.nextAttemptAt ?? null },
    });
    return toDelivery(row);
  }
  async get(id: string) {
    const r = await this.db.notificationDelivery.findUnique({ where: { id } });
    return r ? toDelivery(r) : undefined;
  }
  async update(id: string, patch: Partial<Delivery>, now: Date) {
    const stamp = patch.status ? STAMP[patch.status] : undefined;
    const data = dropUndef({
      status: patch.status, attempts: patch.attempts, error: patch.error === undefined && "error" in patch ? null : patch.error, providerMessageId: patch.providerMessageId,
      nextAttemptAt: "nextAttemptAt" in patch ? (patch.nextAttemptAt ?? null) : undefined, sentAt: patch.sentAt, ...(stamp && stamp !== "sentAt" ? { [stamp]: now } : {}),
    });
    if ("error" in patch && patch.error === undefined) (data as Row).error = null;
    if (Object.keys(data).length) await this.db.notificationDelivery.update({ where: { id }, data });
  }
  async findByProviderId(provider: string, providerMessageId: string) {
    const r = await this.db.notificationDelivery.findFirst({ where: { provider, providerMessageId } });
    return r ? toDelivery(r) : undefined;
  }
  async list(f: DeliveryFilter = {}) {
    const where: Row = dropUndef({ userId: f.userId, channel: f.channel, status: f.status, reminderId: f.reminderId });
    if (f.since) where.queuedAt = { gte: new Date(f.since.getTime() - 7 * DAY_MS) }; // coarse bound; callers filter exactly
    return (await this.db.notificationDelivery.findMany({ where, orderBy: { queuedAt: "asc" }, take: 5000 })).map(toDelivery);
  }
  async retryDue(now: Date) {
    return (await this.db.notificationDelivery.findMany({ where: { status: "queued", nextAttemptAt: { lte: now } }, take: 500 })).map(toDelivery);
  }
}

// ───────────── phone numbers ─────────────
const toPhone = (r: Row): PhoneNumber => ({ userId: r.userId, e164: r.e164, country: r.country, verifiedAt: r.verifiedAt ?? undefined, smsOptIn: !!r.smsConsent && !r.optedOutAt, optedOutAt: r.optedOutAt ?? undefined });
export class PrismaPhoneStore implements PhoneStore {
  constructor(private db: NotificationsDb) {}
  async get(userId: string) {
    const r = await this.db.phoneNumber.findFirst({ where: { userId }, orderBy: { isPrimary: "desc" } });
    return r ? toPhone(r) : undefined;
  }
  async findByE164(e164: string) {
    return (await this.db.phoneNumber.findMany({ where: { e164 } })).map(toPhone);
  }
  async upsert(p: PhoneNumber) {
    const data = { userId: p.userId, country: p.country, verifiedAt: p.verifiedAt ?? null, smsConsent: p.smsOptIn, smsConsentAt: p.smsOptIn ? new Date() : null, optedOutAt: p.optedOutAt ?? null };
    await this.db.phoneNumber.upsert({ where: { e164: p.e164 }, create: { e164: p.e164, ...data }, update: data });
  }
}

// ───────────── inbox ─────────────
const toInbox = (r: Row): InboxRecord => ({ id: r.id, userId: r.userId, type: r.type, priority: r.priority, title: r.title, body: r.body ?? "", actionUrl: r.actionUrl ?? undefined, actionLabel: r.actionLabel ?? undefined, relatedType: r.relatedType ?? undefined, relatedId: r.relatedId ?? undefined, readAt: r.readAt ?? undefined, createdAt: r.createdAt, dedupeKey: r.dedupeKey ?? undefined });

export class PrismaInbox implements InboxStore {
  constructor(private db: NotificationsDb, private retentionDays = INBOX_RETENTION_DAYS) {}
  async create(item: Omit<InboxRecord, "id" | "createdAt" | "readAt">, now: Date) {
    if (item.dedupeKey) {
      const dup = await this.db.notification.findFirst({ where: { userId: item.userId, dedupeKey: item.dedupeKey } });
      if (dup) return toInbox(dup);
    }
    try {
      return toInbox(await this.db.notification.create({ data: { userId: item.userId, type: item.type, priority: toPriorityDb(item.priority), title: item.title, body: item.body, actionUrl: item.actionUrl ?? null, actionLabel: item.actionLabel ?? null, relatedType: item.relatedType ?? null, relatedId: item.relatedId ?? null, dedupeKey: item.dedupeKey ?? null, createdAt: now } }));
    } catch (e) {
      if (isUnique(e) && item.dedupeKey) return toInbox((await this.db.notification.findFirst({ where: { userId: item.userId, dedupeKey: item.dedupeKey } }))!);
      throw e;
    }
  }
  async list(userId: string, f: InboxFilter = {}) {
    const where: Row = { userId, deletedAt: null, ...(f.type ? { type: f.type } : {}), ...(f.unreadOnly ? { readAt: null } : {}) };
    return (await this.db.notification.findMany({ where, orderBy: { createdAt: "desc" }, ...(f.limit ? { take: f.limit } : {}) })).map(toInbox);
  }
  async unreadCount(userId: string) {
    return (await this.db.notification.findMany({ where: { userId, deletedAt: null, readAt: null }, select: { id: true } })).length;
  }
  async stats(userId: string): Promise<InboxStats> {
    const all = await this.list(userId);
    const byType: InboxStats["byType"] = {};
    for (const r of all) {
      const s = (byType[r.type] ??= { total: 0, unread: 0 });
      s.total++;
      if (!r.readAt) s.unread++;
    }
    return { total: all.length, unread: all.filter((r) => !r.readAt).length, byType };
  }
  async markRead(userId: string, id: string, now: Date) {
    const own = await this.db.notification.findFirst({ where: { id, userId, deletedAt: null } });
    if (!own) return false;
    if (!own.readAt) await this.db.notification.update({ where: { id }, data: { readAt: now } });
    return true;
  }
  async markUnread(userId: string, id: string) {
    return (await this.db.notification.updateMany({ where: { id, userId, deletedAt: null }, data: { readAt: null } })).count > 0;
  }
  async markAllRead(userId: string, now: Date) {
    return (await this.db.notification.updateMany({ where: { userId, deletedAt: null, readAt: null }, data: { readAt: now } })).count;
  }
  async delete(userId: string, id: string) {
    return (await this.db.notification.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() } })).count > 0;
  }
  async deleteRead(userId: string) {
    return (await this.db.notification.updateMany({ where: { userId, deletedAt: null, readAt: { not: null } }, data: { deletedAt: new Date() } })).count;
  }
  /** Hard-deletes READ items older than retention (soft-deleted ones too). */
  async cleanup(now: Date) {
    const cutoff = new Date(now.getTime() - this.retentionDays * DAY_MS);
    return (await this.db.notification.deleteMany({ where: { OR: [{ readAt: { lt: cutoff } }, { deletedAt: { lt: cutoff } }] } })).count;
  }
}

// ───────────── preferences ─────────────
export interface PrefsStore {
  get(userId: string): Promise<NotificationPreferences | undefined>;
  set(p: NotificationPreferences): Promise<void>;
}
export class PrismaPrefsStore implements PrefsStore {
  constructor(private db: NotificationsDb) {}
  async get(userId: string) {
    const r = await this.db.notificationPreference.findUnique({ where: { userId } });
    if (!r) return undefined;
    const ch = (r.channels ?? {}) as Row;
    const sms = (r.categories as Row | null)?.sms as Row | undefined;
    return {
      userId, email: ch.email !== false, inApp: (ch.inapp ?? ch.inApp) !== false, sms: { optedIn: !!ch.sms, verifiedPhone: sms?.verifiedPhone, optedOutAt: sms?.optedOutAt },
      quietHours: { start: r.quietHoursStart ?? "21:00", end: r.quietHoursEnd ?? "08:00" }, timeZone: r.timezone ?? undefined,
    } as NotificationPreferences;
  }
  async set(p: NotificationPreferences) {
    const data = { channels: { email: p.email, sms: p.sms.optedIn, inapp: p.inApp }, categories: { sms: { verifiedPhone: p.sms.verifiedPhone ?? null, optedOutAt: p.sms.optedOutAt ?? null } }, quietHoursStart: p.quietHours.start, quietHoursEnd: p.quietHours.end, timezone: p.timeZone ?? null };
    await this.db.notificationPreference.upsert({ where: { userId: p.userId }, create: { userId: p.userId, ...data }, update: data });
  }
  async setMarketingUnsubscribed(userId: string, at: Date | null) {
    await this.db.notificationPreference.upsert({ where: { userId }, create: { userId, channels: { email: true, sms: false, inapp: true }, categories: {}, unsubscribedAt: at }, update: { unsubscribedAt: at } });
  }
  async marketingUnsubscribed(userId: string) {
    return !!(await this.db.notificationPreference.findUnique({ where: { userId } }))?.unsubscribedAt;
  }
}

// ───────────── admin: templates, rules, settings ─────────────
export class PrismaTemplateRepo {
  constructor(private db: NotificationsDb) {}
  list() {
    return this.db.emailTemplate.findMany({ orderBy: { key: "asc" } });
  }
  get(key: string, locale = "en") {
    return this.db.emailTemplate.findUnique({ where: { key_locale: { key, locale } } });
  }
  async upsert(t: { key: string; locale?: string; subject: string; body: string; enabled?: boolean; updatedBy?: string | null }) {
    const locale = t.locale ?? "en";
    const prev = await this.get(t.key, locale);
    const data = { subject: t.subject, body: t.body, enabled: t.enabled ?? true, updatedBy: t.updatedBy ?? null };
    return this.db.emailTemplate.upsert({ where: { key_locale: { key: t.key, locale } }, create: { key: t.key, locale, ...data }, update: { ...data, version: (prev?.version ?? 0) + 1 } });
  }
  /** Admin-edited subject/body override the built-in copy; sms/in-app parts stay as shipped. Copy policy is re-checked in render(). */
  async overrides(base: Record<string, TemplateDef>): Promise<Record<string, TemplateDef>> {
    const out: Record<string, TemplateDef> = {};
    for (const r of await this.db.emailTemplate.findMany({ where: { enabled: true, locale: "en" } })) {
      const b = base[r.key];
      if (b) out[r.key] = { ...b, subject: r.subject, body: r.body };
    }
    return out;
  }
}

export class PrismaRuleRepo {
  constructor(private db: NotificationsDb) {}
  list() {
    return this.db.emailRule.findMany({ orderBy: { key: "asc" } });
  }
  async upsert(r: { key: string; name?: string; trigger?: string; enabled?: boolean; config?: Row; templateKey?: string | null; updatedBy?: string | null }) {
    const data = dropUndef({ name: r.name ?? r.key, trigger: r.trigger ?? "schedule", enabled: r.enabled, config: r.config ?? {}, templateKey: r.templateKey, updatedBy: r.updatedBy });
    return this.db.emailRule.upsert({ where: { key: r.key }, create: { key: r.key, ...data }, update: data });
  }
  touch(key: string, at: Date) {
    return this.db.emailRule.updateMany({ where: { key }, data: { lastRunAt: at } });
  }
  /** Defaults overlaid with email_rule rows (enabled, config.offsetsDays, config.catchUpMs, templateKey). */
  async load(base: Record<string, OffsetRuleConfig> = defaultRules()): Promise<Record<string, OffsetRuleConfig>> {
    const out = { ...base };
    for (const r of await this.db.emailRule.findMany()) {
      const b = out[r.key];
      if (!b) continue;
      const c = (r.config ?? {}) as Row;
      out[r.key] = { ...b, enabled: r.enabled, templateKey: r.templateKey ?? b.templateKey, offsetsDays: Array.isArray(c.offsetsDays) ? c.offsetsDays.filter((n: unknown) => Number.isInteger(n)) : b.offsetsDays, catchUpMs: typeof c.catchUpMs === "number" ? c.catchUpMs : b.catchUpMs };
    }
    return out;
  }
}

export interface NotificationSettings {
  limits: { perHour: number; perDay: number };
  alerts: { limitUsageRatio: number; failureRatio: number; minSample: number };
  quietHours: { startHour: number; endHour: number };
  /** per-plan monthly SMS cap override (billing's plan.smsMonthlyCap stays the source of truth when absent) */
  smsCaps: Partial<Record<"free" | "pro" | "premium", number>>;
}
export class PrismaSettingsRepo {
  constructor(private db: NotificationsDb) {}
  async get<T>(key: string, fallback: T): Promise<T> {
    const r = await this.db.setting.findUnique({ where: { key: `notifications.${key}` } });
    return r ? ({ ...(fallback as object), ...(r.value as object) } as T) : fallback;
  }
  async set(key: string, value: unknown, by?: string | null) {
    await this.db.setting.upsert({ where: { key: `notifications.${key}` }, create: { key: `notifications.${key}`, value, updatedBy: by ?? null }, update: { value, updatedBy: by ?? null } });
  }
  async load(defaults: NotificationSettings): Promise<NotificationSettings> {
    return { limits: await this.get("limits", defaults.limits), alerts: await this.get("alerts", defaults.alerts), quietHours: await this.get("quietHours", defaults.quietHours), smsCaps: await this.get("smsCaps", defaults.smsCaps) };
  }
}
