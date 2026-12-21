import { FakeEmailAdapter, FakeSmsAdapter, SmsRouter } from "./adapters";
import { NotificationService, type EntitlementsPort, type UserDirectoryPort, type UsagePort } from "./service";
import { createNotificationsApiFromService } from "./real";
import type { DeliveryLimits } from "./config";
import type { ChannelEntitlements, UserContact, UserActivityContext } from "./types";

export const FREE_CHANNELS: ChannelEntitlements = { email: true, inApp: true, sms: false, smsMonthlyCap: 0, smsUsed: 0 };
export const PRO_CHANNELS: ChannelEntitlements = { email: true, inApp: true, sms: true, smsMonthlyCap: 20, smsUsed: 0 };

export function defaultContact(userId: string, over: Partial<UserContact> = {}): UserContact {
  return { userId, email: `${userId}@example.test`, name: "Ada", locale: "en", timeZone: "Africa/Lagos", prefs: { emailEnabled: true, smsEnabled: true, inAppEnabled: true, marketingUnsubscribed: false }, ...over };
}

/** Fully wired in-memory notifications with fake adapters and a controllable clock (for tests, WS-Q, UI dev). */
export function createNotificationsHarness(start = new Date("2026-01-01T12:00:00Z"), opts: { limits?: DeliveryLimits } = {}) {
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
  const service = new NotificationService({ email: emailAdapter, sms: new SmsRouter({ "fake-a": smsA, "fake-b": smsB }), entitlements, directory, usage: usagePort, limits: opts.limits, unsubscribeUrl: (u) => `https://uniplanr.example/unsubscribe/${u}` });
  const clock = () => now;
  return {
    api: createNotificationsApiFromService(service, clock),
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
export type NotificationsHarness = ReturnType<typeof createNotificationsHarness>;
