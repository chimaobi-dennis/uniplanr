import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetSingletons } from "../../_shared/singleton";
import { PRO_CHANNELS } from "../harness";
import { applyReceipts, configureNotifications, getNotificationsApi, getSmsPort, getTransactionalMailer, notificationsMode, notificationsState } from "../configure";
import { createTestDb } from "./pg-test-db";

const T0 = new Date("2026-01-01T12:00:00Z");
type T = Awaited<ReturnType<typeof createTestDb>>;
let t: T;
beforeAll(async () => {
  t = await createTestDb();
}, 60_000);
afterAll(async () => void (await t.close()));

describe("configureNotifications", () => {
  it("works in memory mode without configure (fake providers, no users)", async () => {
    resetSingletons();
    expect(notificationsMode()).toBe("memory");
    expect(notificationsState().providers.emailMode).toBe("fake");
    const api = getNotificationsApi();
    expect(await api.notify({ userId: "nobody", key: "advisor_note", vars: { note: "x" }, idempotencyKey: "k" })).toEqual([]);
    await getTransactionalMailer().send({ to: "a@example.test", template: "verify_email", data: { verifyUrl: "https://a.test" } });
  });

  it("wires Prisma, billing entitlements and usage; the cached facade follows reconfiguration", async () => {
    resetSingletons();
    const api = getNotificationsApi(); // cached before configure, as the container does
    const recordUsage = vi.fn<(r: unknown) => Promise<void>>(async () => {});
    const uid = await t.user("cfg@example.test");
    await t.prisma.phoneNumber.create({ data: { userId: uid, e164: "+2348099999999", country: "NG", verifiedAt: T0, smsConsent: true, smsConsentAt: T0 } });
    configureNotifications({
      db: t.prisma, now: () => T0, env: {},
      apis: { billing: { getEntitlements: async () => ({ plan: "pro", channels: { ...PRO_CHANNELS, smsResetsAt: "2026-02-01T00:00:00Z" } }) as never, recordUsage } },
    });
    expect(notificationsMode()).toBe("prisma");

    await api.scheduleForDeadline(uid, { type: "step", id: "st1" }, { at: "2026-01-04T12:00:00Z", timeZone: "Africa/Lagos", label: "Submit form" });
    await api.tick!(T0);
    expect(await api.unreadCount(uid)).toBe(1);
    expect((await api.listInbox(uid))[0]).toMatchObject({ type: "deadline", priority: "high" });
    expect(recordUsage).toHaveBeenCalledOnce();
    expect(recordUsage.mock.calls[0]![0]).toMatchObject({ kind: "sms", feature: "sms.reminder", costMicroUsd: 40_000, plan: "pro", userId: uid });
    expect(notificationsState().providers.smsAdapters.a.sent).toHaveLength(1);
    expect((notificationsState().providers.email as unknown as { sent: unknown[] }).sent).toHaveLength(1);

    await api.tick!(T0); // second tick: nothing new
    expect(notificationsState().providers.smsAdapters.a.sent).toHaveLength(1);

    // STOP via the public API, then prefs round trip
    await api.handleSmsInbound("+2348099999999", "stop");
    expect((await t.prisma.phoneNumber.findFirst({ where: { userId: uid } }))!.optedOutAt).not.toBeNull();
    await api.setPreferences({ userId: uid, email: true, inApp: true, sms: { optedIn: false }, quietHours: { start: "21:00", end: "08:00" } });
    expect((await api.getPreferences(uid)).quietHours.end).toBe("08:00");
  }, 60_000);

  it("lifecycle scan plans welcome/verification for recent users and Brevo receipts apply", async () => {
    const uid = await t.user("fresh@example.test");
    await t.prisma.user.update({ where: { id: uid }, data: { createdAt: new Date(T0.getTime() - 86_400_000) } });
    const api = getNotificationsApi();
    await api.tick!(T0);
    const sent = (notificationsState().providers.email as unknown as { sent: { to: string; subject: string }[] }).sent;
    expect(sent.some((m) => m.to === "fresh@example.test" && /verify/i.test(m.subject))).toBe(true);
    const d = (await t.prisma.notificationDelivery.findMany({ where: { userId: uid, channel: "email" } }))[0]!;
    await applyReceipts([{ provider: d.provider!, providerMessageId: d.providerMessageId!, status: "opened", at: T0 }]);
    expect((await t.prisma.notificationDelivery.findUnique({ where: { id: d.id } }))!.status).toBe("opened");
    expect(getSmsPort()).toBeTruthy();
  }, 60_000);
});
