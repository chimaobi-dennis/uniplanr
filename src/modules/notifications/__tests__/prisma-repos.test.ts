import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIN_MS, DAY_MS } from "../config";
import { SmsRouter, FakeEmailAdapter, FakeSmsAdapter } from "../adapters";
import { PrismaDeliveryStore, PrismaInbox, PrismaPhoneStore, PrismaPrefsStore, PrismaReminderStore, PrismaRuleRepo, PrismaSettingsRepo, PrismaTemplateRepo } from "../prisma-repos";
import { NotificationService } from "../service";
import { TEMPLATES } from "../templates";
import { PRO_CHANNELS, defaultContact } from "../harness";
import { createTestDb } from "./pg-test-db";

type T = Awaited<ReturnType<typeof createTestDb>>;
let t: T;
let uid: string;
const T0 = new Date("2026-01-01T12:00:00Z");
const PHONE = "+2348012345678";

beforeAll(async () => {
  t = await createTestDb();
  uid = await t.user("ada@example.test");
}, 60_000);
afterAll(async () => void (await t.close()));

describe("PrismaReminderStore", () => {
  it("is idempotent by (user, rule, period) and round-trips payload", async () => {
    const s = new PrismaReminderStore(t.db);
    const base = { userId: uid, ruleKey: "deadline.before", periodKey: "s1:1:-3", subjectId: "s1", scheduledAt: T0, templateKey: "deadline_approaching", category: "reminder" as const, priority: "urgent" as const, inboxType: "deadline" as const, smsWorthy: true, vars: { title: "T" } };
    const a = await s.insertIfAbsent(base);
    expect(a).toMatchObject({ status: "pending", priority: "urgent", templateKey: "deadline_approaching", vars: { title: "T" } });
    expect(await s.insertIfAbsent(base)).toBeNull();
    expect((await s.due(T0)).map((r) => r.id)).toContain(a!.id);
    await s.update(a!.id, { status: "skipped" });
    expect((await s.get(a!.id))!.status).toBe("skipped");
    expect(await s.list({ userId: uid, subjectId: "s1", status: "pending" })).toHaveLength(0);
  });
});

describe("PrismaInbox", () => {
  it("creates idempotently, filters, marks read, soft-deletes read, cleans up", async () => {
    const i = new PrismaInbox(t.db);
    const mk = (n: number, type: "deadline" | "payment" = "deadline") => i.create({ userId: uid, type, priority: "urgent", title: `t${n}`, body: "b", dedupeKey: `k${n}` }, T0);
    const a = await mk(1), b = await mk(2, "payment");
    expect((await mk(1)).id).toBe(a.id);
    expect(await i.unreadCount(uid)).toBe(2);
    expect((await i.stats(uid)).byType.payment).toEqual({ total: 1, unread: 1 });
    expect(await i.markRead(uid, a.id, T0)).toBe(true);
    expect(await i.list(uid, { unreadOnly: true })).toHaveLength(1);
    expect(await i.list(uid, { type: "payment" })).toHaveLength(1);
    const other = await t.user("other@example.test");
    expect(await i.markRead(other, b.id, T0)).toBe(false);
    expect(await i.deleteRead(uid)).toBe(1);
    expect(await i.list(uid)).toHaveLength(1);
    expect(await i.markAllRead(uid, T0)).toBe(1);
    expect(await i.cleanup(new Date(T0.getTime() + 31 * DAY_MS))).toBe(2);
  });
});

describe("preferences, templates, rules, settings", () => {
  it("round-trips preferences", async () => {
    const p = new PrismaPrefsStore(t.db);
    expect(await p.get(uid)).toBeUndefined();
    await p.set({ userId: uid, email: true, inApp: true, sms: { optedIn: true, verifiedPhone: PHONE }, quietHours: { start: "22:00", end: "07:00" }, timeZone: "Africa/Lagos" });
    expect(await p.get(uid)).toMatchObject({ sms: { optedIn: true, verifiedPhone: PHONE }, quietHours: { start: "22:00", end: "07:00" }, timeZone: "Africa/Lagos" });
    await p.setMarketingUnsubscribed(uid, T0);
    expect(await p.marketingUnsubscribed(uid)).toBe(true);
  });
  it("template edits become overrides and bump the version", async () => {
    const r = new PrismaTemplateRepo(t.db);
    await r.upsert({ key: "welcome", subject: "Hello {{name}}", body: "Custom body for {{name}}" });
    const v2 = await r.upsert({ key: "welcome", subject: "Hello again {{name}}", body: "Custom body for {{name}}" });
    expect(v2.version).toBe(2);
    const o = await r.overrides(TEMPLATES);
    expect(o.welcome!.subject).toBe("Hello again {{name}}");
    expect(o.welcome!.sms).toBe(TEMPLATES.welcome!.sms);
  });
  it("rule rows override cadence and enabled flag; lastRun is recorded", async () => {
    const r = new PrismaRuleRepo(t.db);
    await r.upsert({ key: "deadline.before", config: { offsetsDays: [-10, -2] }, enabled: true });
    await r.upsert({ key: "reactivation", config: {}, enabled: false });
    const rules = await r.load();
    expect(rules["deadline.before"]!.offsetsDays).toEqual([-10, -2]);
    expect(rules.reactivation!.enabled).toBe(false);
    expect(rules.welcome!.offsetsDays).toEqual([1, 3, 7]);
    await r.touch("deadline.before", T0);
    expect((await r.list()).find((x) => x.key === "deadline.before")!.lastRunAt).toEqual(T0);
  });
  it("settings merge over defaults", async () => {
    const s = new PrismaSettingsRepo(t.db);
    const d = { limits: { perHour: 100, perDay: 1000 }, alerts: { limitUsageRatio: 0.8, failureRatio: 0.1, minSample: 20 }, quietHours: { startHour: 21, endHour: 8 }, smsCaps: {} };
    await s.set("limits", { perHour: 50 });
    expect((await s.load(d)).limits).toEqual({ perHour: 50, perDay: 1000 });
  });
});

describe("NotificationService on Prisma (PGlite)", () => {
  it("sends SMS + email + in-app, persists the log, retries from the DB, and honours STOP", async () => {
    const phones = new PrismaPhoneStore(t.db);
    const user = await t.user("pro@example.test");
    const email = new FakeEmailAdapter();
    const sms = new FakeSmsAdapter("fake-a");
    const usage: string[] = [];
    const svc = new NotificationService({
      reminders: new PrismaReminderStore(t.db), deliveries: new PrismaDeliveryStore(t.db), phones, inbox: new PrismaInbox(t.db),
      email, sms: new SmsRouter({ "fake-a": sms, "fake-b": new FakeSmsAdapter("fake-b") }),
      entitlements: { getChannels: async () => ({ ...PRO_CHANNELS, smsUsed: usage.length }) },
      directory: { getContact: async (u) => defaultContact(u, { email: "pro@example.test" }) },
      usage: { recordSmsUsage: async (a) => void usage.push(a.ref) },
    });
    await svc.verifyPhone({ userId: user, e164: PHONE, country: "NG", verifiedAt: T0, smsOptIn: true });
    expect(await phones.get(user)).toMatchObject({ e164: PHONE, smsOptIn: true });

    email.failNext = { count: 1, retryable: true };
    await svc.scheduleSubject({ id: "s9", userId: user, kind: "deadline", title: "Submit form", at: new Date(T0.getTime() + 3 * DAY_MS), timeZone: "Africa/Lagos" }, T0);
    await svc.tick(T0);
    expect(sms.sent).toHaveLength(1);
    expect(usage).toHaveLength(1);
    expect(await svc.inbox.unreadCount(user)).toBe(1);
    const queued = await svc.deliveries.list({ userId: user, channel: "email", status: "queued" });
    expect(queued).toHaveLength(1);
    expect(queued[0]!.nextAttemptAt!.getTime()).toBe(T0.getTime() + 30 * MIN_MS);
    expect(queued[0]!.body).toContain("Submit form");

    await svc.tick(new Date(T0.getTime() + 30 * MIN_MS));
    expect(email.sent).toHaveLength(1);
    expect((await svc.deliveries.list({ userId: user, channel: "email" }))[0]).toMatchObject({ status: "sent", attempts: 2 });

    // receipts move forward, STOP is immediate
    const d = (await svc.deliveries.list({ userId: user, channel: "sms" }))[0]!;
    await svc.applyReceipt({ provider: d.provider, providerMessageId: d.providerMessageId!, status: "delivered", at: T0 }, T0);
    expect((await svc.deliveries.get(d.id))!.status).toBe("delivered");
    expect((await svc.handleInboundSms({ from: PHONE, body: "STOP", at: T0 })).action).toBe("opted_out");
    expect(await phones.get(user)).toMatchObject({ smsOptIn: false });
    await svc.scheduleSubject({ id: "s10", userId: user, kind: "deadline", title: "Another", at: new Date(T0.getTime() + 3 * DAY_MS), timeZone: "Africa/Lagos" }, T0);
    await svc.tick(T0);
    expect(sms.sent).toHaveLength(1);
    expect(email.sent).toHaveLength(2);
  }, 60_000);
});
