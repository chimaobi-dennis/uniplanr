import { describe, expect, it } from "vitest";
import { DAY_MS, MIN_MS } from "../config";
import { createNotificationsHarness, FREE_CHANNELS, PRO_CHANNELS } from "../harness";
import type { ReminderSubject } from "../types";

const T0 = new Date("2026-01-01T12:00:00Z");
const PHONE = "+2348012345678";
const NO_EMAIL = { emailEnabled: false, smsEnabled: true, inAppEnabled: true, marketingUnsubscribed: false };
const deadline = (over: Partial<ReminderSubject> = {}): ReminderSubject => ({ id: "s1", userId: "u1", kind: "deadline", title: "Submit portal form", at: new Date(T0.getTime() + 3 * DAY_MS), timeZone: "Africa/Lagos", ...over });

async function setup(plan: "free" | "pro" = "pro", start = T0, opts?: Parameters<typeof createNotificationsHarness>[1], prefs?: typeof NO_EMAIL, phone = PHONE, country = "NG") {
  const h = createNotificationsHarness(start, opts);
  h.addUser("u1", { channels: plan === "pro" ? PRO_CHANNELS : FREE_CHANNELS, contact: prefs ? { prefs } : undefined });
  await h.service.verifyPhone({ userId: "u1", e164: phone, country, verifiedAt: start, smsOptIn: true });
  return h;
}

describe("delivery by plan", () => {
  it("Free: email + in-app, no SMS", async () => {
    const h = await setup("free");
    await h.service.scheduleSubject(deadline(), h.now()); // the 3-day reminder is due now
    await h.tick();
    expect(h.email.sent).toHaveLength(1);
    expect(h.sms.a.sent).toHaveLength(0);
    expect(await h.api.unreadCount("u1")).toBe(1);
  });
  it("Pro: SMS + email + in-app; SMS cost logged per message and counted by billing", async () => {
    const h = await setup("pro");
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.sms.a.sent).toHaveLength(1);
    expect(h.sms.a.sent[0]!.body).toContain("Submit portal form");
    expect(h.email.sent).toHaveLength(1);
    expect(h.smsUsage).toHaveLength(1);
    expect(h.smsUsage[0]).toMatchObject({ country: "NG", costMicroUsd: 40_000 });
  });
  it("copy never claims Uniplanr submits applications or collects university fees", async () => {
    const h = await setup("pro");
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.email.sent[0]!.text).toContain("pay any university fees directly to the university");
    expect(h.email.sent[0]!.text).not.toMatch(/we (will )?submit/i);
  });
  it("stops SMS once the monthly cap is used and still emails", async () => {
    const h = await setup("pro");
    h.setChannels("u1", { ...PRO_CHANNELS, smsMonthlyCap: 1 });
    await h.service.scheduleSubject(deadline({ id: "a" }), h.now());
    await h.service.scheduleSubject(deadline({ id: "b" }), h.now());
    await h.tick();
    expect(h.sms.a.sent).toHaveLength(1);
    expect(h.email.sent).toHaveLength(2);
  });
});

describe("idempotency and rescheduling", () => {
  it("running the scheduler twice sends nothing twice", async () => {
    const h = await setup("free");
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    await h.tick();
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.email.sent).toHaveLength(1);
  });
  it("notify() is idempotent by key", async () => {
    const h = await setup("free");
    const ev = { userId: "u1", key: "advisor_note", vars: { note: "Hi" }, idempotencyKey: "note-1" };
    expect(await h.api.notify(ev)).not.toHaveLength(0);
    expect(await h.api.notify(ev)).toHaveLength(0);
    expect(h.email.sent).toHaveLength(1);
  });
  it("a changed deadline cancels pending reminders and plans new ones", async () => {
    const h = await setup("free");
    const d = deadline({ at: new Date(T0.getTime() + 40 * DAY_MS) });
    expect((await h.service.scheduleSubject(d, h.now())).created).toBe(8);
    const newAt = T0.getTime() + 60 * DAY_MS;
    expect(await h.service.scheduleSubject({ ...d, at: new Date(newAt) }, h.now())).toEqual({ created: 8, cancelled: 8 });
    const pending = await h.service.reminders.list({ status: "pending" });
    expect(pending).toHaveLength(8);
    expect(pending.every((r) => r.periodKey.startsWith(`s1:${newAt}:`))).toBe(true);
  });
  it("deadline change notifies the student once", async () => {
    const h = await setup("free");
    const d = deadline({ at: new Date(T0.getTime() + 40 * DAY_MS) });
    await h.service.scheduleSubject(d, h.now());
    const moved = { ...d, at: new Date(T0.getTime() + 50 * DAY_MS) };
    await h.service.onDeadlineChanged(moved, d.at, h.now());
    await h.service.onDeadlineChanged(moved, d.at, h.now());
    expect(h.email.sent.filter((m) => m.subject.startsWith("Deadline changed"))).toHaveLength(1);
  });
  it("completed steps cancel their pending reminders", async () => {
    const h = await setup("free");
    await h.service.scheduleSubject(deadline({ at: new Date(T0.getTime() + 40 * DAY_MS) }), h.now());
    expect(await h.service.cancelSubject("u1", "s1")).toBe(8);
  });
});

describe("quiet hours", () => {
  it("holds email/SMS until the student's morning, in-app is immediate, no duplicates", async () => {
    const h = await setup("pro", new Date("2026-01-01T22:30:00Z")); // 23:30 in Lagos
    await h.service.scheduleSubject(deadline({ at: new Date("2026-01-02T22:30:00Z") }), h.now()); // 1-day reminder due now
    await h.tick();
    expect(h.email.sent).toHaveLength(0);
    expect(h.sms.a.sent).toHaveLength(0);
    expect(await h.api.unreadCount("u1")).toBe(1);
    h.setNow(new Date("2026-01-02T07:00:00Z"));
    await h.tick();
    expect(h.email.sent).toHaveLength(1);
    expect(h.sms.a.sent).toHaveLength(1);
    expect(await h.api.unreadCount("u1")).toBe(1);
  });
});

describe("SMS opt-out, fallback and receipts", () => {
  it("STOP is honoured immediately: queued SMS cancelled, later reminders skip SMS", async () => {
    const h = await setup("pro");
    h.sms.a.failNext = { count: 1, retryable: true }; // leaves the SMS queued for retry
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(await h.service.deliveries.list({ channel: "sms", status: "queued" })).toHaveLength(1);
    await h.api.handleSmsInbound(PHONE, " stop ");
    expect(await h.service.deliveries.list({ channel: "sms", status: "queued" })).toHaveLength(0);
    h.advance(31 * MIN_MS);
    await h.tick();
    await h.service.scheduleSubject(deadline({ id: "s2" }), h.now());
    await h.tick();
    expect(h.sms.a.sent).toHaveLength(0);
    expect(h.email.sent.length).toBeGreaterThan(1);
  });
  it("STOP/START keywords and replies", async () => {
    const h = await setup("pro");
    expect((await h.service.handleInboundSms({ from: PHONE, body: "STOP", at: h.now() })).action).toBe("opted_out");
    expect(await h.service.phones.get("u1")).toMatchObject({ smsOptIn: false });
    expect((await h.service.handleInboundSms({ from: PHONE, body: "start", at: h.now() })).action).toBe("opted_in");
    expect((await h.service.handleInboundSms({ from: PHONE, body: "help", at: h.now() })).action).toBe("help");
    expect((await h.service.handleInboundSms({ from: PHONE, body: "hello", at: h.now() })).action).toBe("ignored");
  });
  it("START re-subscribes a verified number", async () => {
    const h = await setup("pro");
    await h.service.handleInboundSms({ from: PHONE, body: "STOP", at: h.now() });
    await h.service.handleInboundSms({ from: PHONE, body: "START", at: h.now() });
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.sms.a.sent).toHaveLength(1);
  });
  it("falls back to email when SMS fails and email is off by preference", async () => {
    const h = await setup("pro", T0, undefined, NO_EMAIL);
    h.sms.a.failNext = { count: 1, retryable: false };
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.email.sent).toHaveLength(1);
    expect((await h.service.deliveries.list({ channel: "email" }))[0]!.fallbackFor).toBeTruthy();
  });
  it("SMS to a disabled country is never sent; email-off preference is respected, in-app still shows", async () => {
    const h = await setup("pro", T0, undefined, NO_EMAIL, "+923001234567", "PK"); // PK disabled in the route table
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect(h.sms.a.sent).toHaveLength(0);
    expect(h.email.sent).toHaveLength(0);
    expect(await h.api.unreadCount("u1")).toBe(1);
  });
  it("receipts only move forward; an SMS failure receipt triggers email fallback", async () => {
    const h = await setup("pro", T0, undefined, NO_EMAIL);
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    const sms = (await h.service.deliveries.list({ channel: "sms" }))[0]!;
    const rc = async (status: "delivered" | "failed") => h.service.applyReceipt({ provider: sms.provider, providerMessageId: sms.providerMessageId!, status, at: h.now() }, h.now());
    await rc("delivered");
    expect((await h.service.deliveries.get(sms.id))!.status).toBe("delivered");
    await rc("failed");
    expect((await h.service.deliveries.get(sms.id))!.status).toBe("failed");
    expect(h.email.sent).toHaveLength(1);
  });
  it("email receipts: opened then clicked, never back to delivered", async () => {
    const h = await setup("free");
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    const e = (await h.service.deliveries.list({ channel: "email" }))[0]!;
    const rc = async (status: "delivered" | "opened" | "clicked") => h.service.applyReceipt({ provider: e.provider, providerMessageId: e.providerMessageId!, status, at: h.now() }, h.now());
    await rc("opened");
    await rc("delivered");
    expect((await h.service.deliveries.get(e.id))!.status).toBe("opened");
    await rc("clicked");
    expect((await h.service.deliveries.get(e.id))!.status).toBe("clicked");
  });
});

describe("retry and limits", () => {
  it("retries 3 times, 30 minutes apart, then fails", async () => {
    const h = await setup("free");
    h.email.failNext = { count: 4, retryable: true };
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    const id = (await h.service.deliveries.list({ channel: "email" }))[0]!.id;
    expect(await h.service.deliveries.get(id)).toMatchObject({ status: "queued", attempts: 1 });
    expect((await h.service.deliveries.get(id))!.nextAttemptAt!.getTime() - h.now().getTime()).toBe(30 * MIN_MS);
    for (let i = 0; i < 3; i++) {
      h.advance(30 * MIN_MS);
      await h.tick();
    }
    expect(await h.service.deliveries.get(id)).toMatchObject({ status: "failed", attempts: 4 });
    expect(h.email.sent).toHaveLength(0);
  });
  it("succeeds on a later retry", async () => {
    const h = await setup("free");
    h.email.failNext = { count: 2, retryable: true };
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    for (let i = 0; i < 2; i++) {
      h.advance(30 * MIN_MS);
      await h.tick();
    }
    expect(h.email.sent).toHaveLength(1);
    expect((await h.service.deliveries.list({ channel: "email" }))[0]).toMatchObject({ status: "sent", attempts: 3 });
  });
  it("non-retryable errors fail at once", async () => {
    const h = await setup("free");
    h.email.failNext = { count: 1, retryable: false };
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    expect((await h.service.deliveries.list({ channel: "email" }))[0]).toMatchObject({ status: "failed", attempts: 1 });
  });
  it("enforces the hourly limit by holding messages, and raises an alert", async () => {
    const h = await setup("free", T0, { limits: { perHour: 2, perDay: 1000 } });
    for (const id of ["a", "b", "c"]) await h.service.scheduleSubject(deadline({ id }), h.now());
    await h.tick();
    expect(h.email.sent).toHaveLength(2);
    expect((await h.service.checkAlerts(h.now())).map((a) => a.kind)).toContain("hourly_limit");
    h.advance(61 * MIN_MS);
    await h.tick();
    expect(h.email.sent).toHaveLength(3);
  });
  it("default limits are 100/hour and 1000/day", async () => {
    const { DEFAULT_LIMITS } = await import("../config");
    expect(DEFAULT_LIMITS).toEqual({ perHour: 100, perDay: 1000 });
  });
});

describe("admin stats", () => {
  it("reports per-day sent/failed counts and SMS cost", async () => {
    const h = await setup("pro");
    await h.service.scheduleSubject(deadline(), h.now());
    await h.tick();
    const today = (await h.service.dailyStats(h.now(), 2)).at(-1)!;
    expect(today).toMatchObject({ sent: 2, failed: 0, smsCostMicroUsd: 40_000 });
  });
});

describe("lifecycle through the scheduler", () => {
  it("welcome day 1 reaches a marketing-unsubscribed user only in-app", async () => {
    const h = createNotificationsHarness(new Date("2026-01-02T12:30:00Z"));
    h.addUser("u1", { contact: { prefs: { emailEnabled: true, smsEnabled: false, inAppEnabled: true, marketingUnsubscribed: true } } });
    await h.planLifecycle({ userId: "u1", signedUpAt: T0, emailVerified: true, profileComplete: true });
    await h.tick();
    expect(h.email.sent).toHaveLength(0);
    expect(await h.api.unreadCount("u1")).toBe(1);
  });
});
