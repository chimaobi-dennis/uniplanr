import { FakeEmailAdapter, FakeSmsAdapter, SmsRouter } from "./adapters";
import { NotificationService, type EntitlementsPort, type UserDirectoryPort, type UsagePort } from "./service";
import type { ChannelEntitlements, InboxItem, InboxType, NotifyEvent, ReminderSubject, UserContact, UserActivityContext } from "./types";

export * from "./types";
export * from "./config";
export { render, copyViolations, TEMPLATES, EMAIL_FOOTER, TemplateError } from "./templates";
export { planChannels, type ChannelPlan } from "./channels";
export { SmsRouter, FakeEmailAdapter, FakeSmsAdapter, smsSegments } from "./adapters";
export type { EmailAdapter, SmsAdapter, Receipt, SendResult } from "./adapters";
export { NotificationService } from "./service";
export type { EntitlementsPort, UserDirectoryPort, UsagePort, PersonalizerPort, Alert } from "./service";
export { deadlineToSubject, eventToSubject } from "./guides-adapter";

/** Public API other modules and the UI use. */
export interface NotificationsApi {
  notify(e: NotifyEvent): Promise<void>;
  scheduleSubject(s: ReminderSubject): { created: number; cancelled: number };
  onDeadlineChanged(s: ReminderSubject, oldAt: Date | null): Promise<unknown>;
  listInbox(userId: string, f?: { type?: InboxType; unreadOnly?: boolean; limit?: number }): InboxItem[];
  unreadCount(userId: string): number;
  markRead(userId: string, id: string): boolean;
  markAllRead(userId: string): number;
  deleteRead(userId: string): number;
  handleInboundSms(a: { from: string; body: string }): { action: string; reply?: string };
}

export function createNotificationsApi(svc: NotificationService, clock: () => Date): NotificationsApi {
  return {
    notify: async (e) => void (await svc.notify(e, clock())),
    scheduleSubject: (s) => svc.scheduleSubject(s, clock()),
    onDeadlineChanged: (s, oldAt) => svc.onDeadlineChanged(s, oldAt, clock()),
    listInbox: (u, f) => svc.inbox.list(u, f),
    unreadCount: (u) => svc.inbox.unreadCount(u),
    markRead: (u, id) => svc.inbox.markRead(u, id, clock()),
    markAllRead: (u) => svc.inbox.markAllRead(u, clock()),
    deleteRead: (u) => svc.inbox.deleteRead(u),
    handleInboundSms: (a) => svc.handleInboundSms({ ...a, at: clock() }),
  };
}

export const FREE_CHANNELS: ChannelEntitlements = { email: true, inApp: true, sms: false, smsMonthlyCap: 0, smsUsed: 0 };
export const PRO_CHANNELS: ChannelEntitlements = { email: true, inApp: true, sms: true, smsMonthlyCap: 20, smsUsed: 0 };

export function defaultContact(userId: string, over: Partial<UserContact> = {}): UserContact {
  return { userId, email: `${userId}@example.test`, name: "Ada", locale: "en", timeZone: "Africa/Lagos", prefs: { emailEnabled: true, smsEnabled: true, inAppEnabled: true, marketingUnsubscribed: false }, ...over };
}

/** Fully wired in-memory notifications with fake adapters and a controllable clock (for tests, WS-Q, UI dev). */
export function createNotificationsFake(start = new Date("2026-01-01T12:00:00Z")) {
  let now = start;
  const contacts = new Map<string, UserContact>();
  const channels = new Map<string, ChannelEntitlements>();
  const usage: { userId: string; ref: string; costMicroUsd: number; country: string }[] = [];
  const emailAdapter = new FakeEmailAdapter();
  const smsA = new FakeSmsAdapter("fake-a");
  const smsB = new FakeSmsAdapter("fake-b");
  const entitlements: EntitlementsPort = { getChannels: async (u) => ({ ...(channels.get(u) ?? FREE_CHANNELS), smsUsed: usage.filter((x) => x.userId === u).length }) };
  const directory: UserDirectoryPort = { getContact: async (u) => contacts.get(u) };
  const usagePort: UsagePort = { recordSmsUsage: async (a) => void (usage.some((x) => x.ref === a.ref) || usage.push(a)) };
  const service = new NotificationService({ email: emailAdapter, sms: new SmsRouter({ "fake-a": smsA, "fake-b": smsB }), entitlements, directory, usage: usagePort, unsubscribeUrl: (u) => `https://uniplanr.example/unsubscribe/${u}` });
  const clock = () => now;
  return {
    api: createNotificationsApi(service, clock),
    service,
    email: emailAdapter,
    sms: { a: smsA, b: smsB },
    smsUsage: usage,
    now: clock,
    setNow: (d: Date) => void (now = d),
    advance: (ms: number) => void (now = new Date(now.getTime() + ms)),
    addUser: (userId: string, o: { contact?: Partial<UserContact>; channels?: ChannelEntitlements } = {}) => {
      contacts.set(userId, defaultContact(userId, o.contact));
      channels.set(userId, o.channels ?? FREE_CHANNELS);
    },
    setChannels: (userId: string, c: ChannelEntitlements) => void channels.set(userId, c),
    planLifecycle: (u: UserActivityContext) => service.planLifecycle(u, now),
    tick: () => service.tick(now),
  };
}
export type NotificationsFake = ReturnType<typeof createNotificationsFake>;
