import type { Entitlements } from "@/contracts";
import { globalSingleton } from "../_shared/singleton";
import { isFeatureEnabled } from "../_shared/system-settings";
import type { Receipt } from "./adapters";
import type { NotificationsApi } from "./api";
import { DEFAULT_ALERTS, DEFAULT_LIMITS, DEFAULT_QUIET_HOURS, defaultRules, type OffsetRuleConfig } from "./config";
import { PrismaDeliveryStore, PrismaInbox, PrismaPhoneStore, PrismaPrefsStore, PrismaReminderStore, PrismaRuleRepo, PrismaSettingsRepo, PrismaTemplateRepo, type NotificationSettings, type NotificationsDb } from "./prisma-repos";
import { activityContext, loadLifecycleSignals, type SignalDb } from "./lifecycle-signals";
import { createProviders, type ProviderEnv } from "./providers";
import { createNotificationsApiFromService } from "./real";
import { NotificationService, type EntitlementsPort, type UsagePort, type UserDirectoryPort } from "./service";
import { InMemoryPrefsStore, type PrefsStore } from "./stores";
import { TEMPLATES } from "./templates";
import type { ChannelEntitlements, UserActivityContext, UserContact } from "./types";

/** Structural subset of the composition root's ModuleDeps (src/server/ports.ts): this module never imports src/server. */
export interface ConfigureDeps {
  db: unknown | null;
  dbMode?: string;
  apis?: {
    billing?: {
      getEntitlements(userId: string): Promise<Entitlements>;
      recordUsage(record: never): Promise<void>;
    };
  };
  now?: () => Date;
  env?: ProviderEnv;
  fetch?: typeof fetch;
  /** Decrypted Brevo key from encrypted settings (wins over env). */
  brevoApiKey?: string;
}

interface State {
  mode: "memory" | "prisma";
  service: NotificationService;
  api: NotificationsApi;
  providers: ReturnType<typeof createProviders>;
  prefs: PrefsStore;
  admin?: { templates: PrismaTemplateRepo; rules: PrismaRuleRepo; settings: PrismaSettingsRepo };
  tick(now?: Date): Promise<void>;
  applyReceipts(r: Receipt[]): Promise<void>;
}
const holder = () => globalSingleton("notifications.state", () => ({ current: undefined as State | undefined }));

const freeChannels = (): ChannelEntitlements => ({ email: true, inApp: true, sms: false, smsMonthlyCap: 0, smsUsed: 0 });
const hour = (hhmm: string | null | undefined, d: number) => (hhmm && /^\d{2}:\d{2}$/.test(hhmm) ? Number(hhmm.slice(0, 2)) : d);

function billingPorts(deps: ConfigureDeps, now: () => Date): { entitlements: EntitlementsPort; usage: UsagePort } {
  const b = deps.apis?.billing;
  return {
    entitlements: { getChannels: async (u) => {
      const ch = b ? (await b.getEntitlements(u)).channels : freeChannels();
      // Operators can switch SMS off for everyone from the admin console (feature flag `sms.reminders`).
      return ch.sms && !(await isFeatureEnabled("sms.reminders", u)) ? { ...ch, sms: false } : ch;
    } },
    usage: {
      async recordSmsUsage(a) {
        if (!b) return;
        const e = await b.getEntitlements(a.userId);
        await b.recordUsage({ userId: a.userId, plan: e.plan, kind: "sms", feature: "sms.reminder", provider: "sms", model: "sms", units: 1, ref: a.ref, costMicroUsd: a.costMicroUsd, at: now().toISOString(), tokensIn: 0, tokensOut: 0, latencyMs: 0, success: true, fallbackUsed: false } as never);
      },
    },
  };
}

function prismaDirectory(db: NotificationsDb & { user: { findUnique(a: Record<string, unknown>): Promise<Record<string, any> | null> } }): UserDirectoryPort { // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    async getContact(userId): Promise<UserContact | undefined> {
      const u = await db.user.findUnique({ where: { id: userId } });
      if (!u || u.deletedAt || u.status === "suspended") return undefined;
      const pref = await db.notificationPreference.findUnique({ where: { userId } });
      const ch = (pref?.channels ?? {}) as Record<string, unknown>;
      return {
        userId, email: u.email, name: u.name ?? "there", locale: u.locale ?? "en", timeZone: pref?.timezone ?? u.timezone ?? "UTC",
        prefs: { emailEnabled: ch.email !== false, smsEnabled: true, inAppEnabled: (ch.inapp ?? ch.inApp) !== false, marketingUnsubscribed: !!pref?.unsubscribedAt, quietHours: { startHour: hour(pref?.quietHoursStart, DEFAULT_QUIET_HOURS.startHour), endHour: hour(pref?.quietHoursEnd, DEFAULT_QUIET_HOURS.endHour) } },
      };
    },
  };
}

function build(deps: ConfigureDeps): State {
  const now = deps.now ?? (() => new Date());
  const providers = createProviders(deps.env ?? (process.env as ProviderEnv), { fetch: deps.fetch, apiKeyOverride: deps.brevoApiKey });
  const { entitlements, usage } = billingPorts(deps, now);
  const db = deps.db as (NotificationsDb & { user: never }) | null;

  if (!db) {
    const service = new NotificationService({ email: providers.email, sms: providers.smsRouter, entitlements, directory: { getContact: async () => undefined }, usage });
    const prefs = new InMemoryPrefsStore();
    const api = createNotificationsApiFromService(service, now, prefs);
    return { mode: "memory", service, api, providers, prefs, tick: (n) => service.tick(n ?? now()).then(() => undefined), applyReceipts: async (r) => void (await Promise.all(r.map((x) => service.applyReceipt(x, now())))) };
  }

  const prefs = new PrismaPrefsStore(db);
  const templates = new PrismaTemplateRepo(db);
  const rules = new PrismaRuleRepo(db);
  const settings = new PrismaSettingsRepo(db);
  const defaults: NotificationSettings = { limits: DEFAULT_LIMITS, alerts: DEFAULT_ALERTS, quietHours: { ...DEFAULT_QUIET_HOURS }, smsCaps: {} };
  const service = new NotificationService({
    reminders: new PrismaReminderStore(db), deliveries: new PrismaDeliveryStore(db), phones: new PrismaPhoneStore(db), inbox: new PrismaInbox(db),
    email: providers.email, sms: providers.smsRouter, entitlements, directory: prismaDirectory(db as never), usage,
    loadRules: () => rules.load(defaultRules() as Record<string, OffsetRuleConfig>),
    loadTemplates: () => templates.overrides(TEMPLATES),
    loadSettings: async () => { const s = await settings.load(defaults); return { limits: s.limits, alerts: s.alerts }; },
  });
  const api = createNotificationsApiFromService(service, now, prefs);
  const scanLifecycle = async (n: Date) => {
    const since = new Date(n.getTime() - 45 * 86_400_000);
    const users = await (db as unknown as { user: { findMany(a: Record<string, unknown>): Promise<Record<string, any>[]> } }).user.findMany({ where: { deletedAt: null, OR: [{ createdAt: { gte: since } }, { lastActiveAt: { gte: since } }] }, take: 5000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
    const signals = await loadLifecycleSignals(db as unknown as SignalDb, users.map((u) => String(u.id)), n);
    for (const u of users) {
      const ctx: UserActivityContext = activityContext({ id: u.id, createdAt: u.createdAt, emailVerifiedAt: u.emailVerifiedAt, lastActiveAt: u.lastActiveAt }, signals.get(String(u.id)) ?? { profileComplete: false });
      await service.planLifecycle(ctx, n);
    }
  };
  return {
    mode: "prisma", service, api, providers, prefs, admin: { templates, rules, settings },
    async tick(n = now()) { await scanLifecycle(n); await service.tick(n); },
    applyReceipts: async (r) => void (await Promise.all(r.map((x) => service.applyReceipt(x, now())))),
  };
}

/** Composition hook (src/server/container.ts calls this with ModuleDeps). Safe to call again: replaces the state. */
export function configureNotifications(deps: ConfigureDeps): void {
  holder().current = build(deps);
}
export const notificationsState = (): State => (holder().current ??= build({ db: null }));
/** Stable facade: callers may cache it before configureNotifications runs; every call resolves the current state. */
const facade: NotificationsApi = {
  notify: (e) => notificationsState().api.notify(e),
  listInbox: (u, o) => notificationsState().api.listInbox(u, o),
  unreadCount: (u) => notificationsState().api.unreadCount(u),
  markRead: (u, id) => notificationsState().api.markRead(u, id),
  markAllRead: (u) => notificationsState().api.markAllRead(u),
  deleteRead: (u) => notificationsState().api.deleteRead(u),
  getPreferences: (u) => notificationsState().api.getPreferences(u),
  setPreferences: (p) => notificationsState().api.setPreferences(p),
  scheduleForDeadline: (u, r, d) => notificationsState().api.scheduleForDeadline(u, r, d),
  rescheduleOnChange: (r, d) => notificationsState().api.rescheduleOnChange(r, d),
  handleSmsInbound: (f, t) => notificationsState().api.handleSmsInbound(f, t),
  tick: (n) => notificationsState().tick(n),
};
export const getNotificationsApi = (): NotificationsApi => facade;
/** For accounts: verification/reset/invite mail (MailerPort) and phone-verification SMS (SmsPort). */
export const getTransactionalMailer = () => notificationsState().providers.mailer;
export const getSmsPort = () => notificationsState().providers.sms;
/** Brevo webhook bridge: the route maps events with brevoEventsToReceipts and calls this. */
export const applyReceipts = (r: Receipt[]) => notificationsState().applyReceipts(r);
/** Inbound SMS from a provider webhook (STOP / START / HELP are handled by the service). */
export const handleSmsInbound = (from: string, text: string) => notificationsState().api.handleSmsInbound(from, text);
export const notificationsMode = () => notificationsState().mode;
