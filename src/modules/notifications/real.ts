import type { Deadline, DeliveryReceipt, InboxItem, NotificationPreferences, NotifyEvent } from "@/contracts";
import { notImplemented } from "../_shared/select";
import type { NotificationsApi } from "./api";
import type { NotificationService } from "./service";
import type { Category, InboxRecord, InboxType, Priority } from "./types";

/** Which category/priority/inbox type each template belongs to (used for events arriving via the contract `notify`). */
const EVENT_META: Record<string, { category: Category; priority: Priority; inboxType: InboxType; smsWorthy: boolean }> = {
  deadline_changed: { category: "reminder", priority: "high", inboxType: "deadline", smsWorthy: true },
  requirement_changed: { category: "reminder", priority: "high", inboxType: "application", smsWorthy: false },
  step_stalled: { category: "reminder", priority: "normal", inboxType: "application", smsWorthy: false },
  plan_created: { category: "transactional", priority: "normal", inboxType: "system", smsWorthy: false },
  advisor_note: { category: "transactional", priority: "high", inboxType: "advisor", smsWorthy: false },
  receipt: { category: "transactional", priority: "normal", inboxType: "payment", smsWorthy: false },
  welcome: { category: "marketing", priority: "normal", inboxType: "system", smsWorthy: false },
  verify: { category: "transactional", priority: "high", inboxType: "system", smsWorthy: false },
};

const toIso = (d: Date) => d.toISOString();
const toContract = (r: InboxRecord): InboxItem => ({ id: r.id, userId: r.userId, type: r.type, priority: r.priority, title: r.title, body: r.body, actionUrl: r.actionUrl, actionLabel: r.actionLabel, relatedType: r.relatedType, relatedId: r.relatedId, readAt: r.readAt && toIso(r.readAt), createdAt: toIso(r.createdAt) });

export interface PrefsStore {
  get(userId: string): NotificationPreferences | undefined;
  set(p: NotificationPreferences): void;
}

/** Contract-shaped API over the real service. Persistence stores are swapped in once WS-A tables exist. */
export function createNotificationsApiFromService(svc: NotificationService, clock: () => Date, prefs: PrefsStore = mapPrefs()): NotificationsApi {
  return {
    async notify(event: NotifyEvent): Promise<DeliveryReceipt[]> {
      const meta = EVENT_META[event.key] ?? { category: "transactional" as const, priority: "normal" as const, inboxType: "system" as const, smsWorthy: false };
      const now = clock();
      const r = await svc.notify({ userId: event.userId, templateKey: event.key, vars: event.vars, idempotencyKey: event.idempotencyKey, relatedType: event.subjectRef?.type, relatedId: event.subjectRef?.id, ...meta, inboxType: event.category ?? meta.inboxType, priority: event.priority ?? meta.priority, smsWorthy: event.smsWorthy ?? meta.smsWorthy }, now);
      if (!r) return [];
      return (await svc.deliveries.list({ reminderId: r.id })).map((d) => ({
        id: d.id, userId: d.userId, channel: d.channel, eventKey: event.key, idempotencyKey: event.idempotencyKey, status: d.status, provider: d.provider, providerMessageId: d.providerMessageId, costMicroUsd: d.costMicroUsd, fallbackFrom: d.fallbackFor ? "sms" : undefined, error: d.error, at: toIso(d.updatedAt),
      }));
    },
    async listInbox(userId, opts) {
      return (await svc.inbox.list(userId, { unreadOnly: opts?.unreadOnly })).map(toContract);
    },
    async unreadCount(userId) {
      return svc.inbox.unreadCount(userId);
    },
    async markRead(userId, id) {
      await svc.inbox.markRead(userId, id, clock());
    },
    async markAllRead(userId) {
      await svc.inbox.markAllRead(userId, clock());
    },
    async deleteRead(userId) {
      return svc.inbox.deleteRead(userId);
    },
    async getPreferences(userId) {
      return prefs.get(userId) ?? { userId, email: true, inApp: true, sms: { optedIn: false }, quietHours: { start: "21:00", end: "08:00" } };
    },
    async setPreferences(p) {
      prefs.set(p);
    },
    async scheduleForDeadline(userId, ref, deadline: Deadline) {
      await svc.scheduleSubject({ id: ref.id, userId, kind: "deadline", title: deadline.label ?? `${ref.type} deadline`, at: new Date(deadline.at), timeZone: deadline.timeZone }, clock());
    },
    async rescheduleOnChange(ref, deadline: Deadline) {
      const users = new Set((await svc.reminders.list({ subjectId: ref.id, status: "pending" })).map((r) => r.userId));
      for (const userId of users) await svc.onDeadlineChanged({ id: ref.id, userId, kind: "deadline", title: deadline.label ?? `${ref.type} deadline`, at: new Date(deadline.at), timeZone: deadline.timeZone }, null, clock());
    },
    async handleSmsInbound(from, text) {
      await svc.handleInboundSms({ from, body: text, at: clock() });
    },
  };
}

function mapPrefs(): PrefsStore {
  const m = new Map<string, NotificationPreferences>();
  return { get: (u) => m.get(u), set: (p) => void m.set(p.userId, p) };
}

// TODO(WS-A): back stores with prisma (Reminder, Notification, NotificationDelivery, PhoneNumber) and wire billing/guides/accounts ports.
export function createNotificationsReal(): NotificationsApi {
  return notImplemented("notifications");
}
