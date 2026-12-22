// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createSqlCommsOverrides } from "@/modules/admin";
import { PrismaRuleRepo, PrismaSettingsRepo, PrismaTemplateRepo, TEMPLATES, defaultRules, DEFAULT_ALERTS, DEFAULT_LIMITS, DEFAULT_QUIET_HOURS, type NotificationSettings } from "@/modules/notifications";
import { withSearchPath } from "../db";

/** What an operator saves in the email console is what the notifications module reads on the next send. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Db = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Db;
const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const audit: string[] = [];
const ctx = () => ({ actor: { userId: ADMIN, roles: ["admin"] }, at: new Date().toISOString(), write: async (a: string) => { audit.push(a); } }) as never;
let repos: { templates: PrismaTemplateRepo; rules: PrismaRuleRepo; settings: PrismaSettingsRepo };
const sent: string[] = [];

beforeAll(async () => {
  pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); db = withSearchPath(pg.client as never, "uniplanr") as never as Db;
  repos = { templates: new PrismaTemplateRepo(pg.client as never), rules: new PrismaRuleRepo(pg.client as never), settings: new PrismaSettingsRepo(pg.client as never) };
}, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("admin email console on the real tables", () => {
  it("templates: the built-ins are listed, an edit is stored and overrides what notifications renders, unsafe copy and unknown keys are refused", async () => {
    const comms = createSqlCommsOverrides(db as never, repos, () => ({ name: "brevo", send: async (m) => { sent.push(m.to); return { ok: true as const }; } }));
    const list = await comms.templates();
    expect(list.map((t) => t.key).sort()).toEqual(Object.keys(TEMPLATES).sort());
    expect(list.find((t) => t.key === "welcome")!.updatedAt).toBe(""); // never edited: not invented
    await comms.saveTemplate(ctx(), { key: "welcome", name: "Welcome", subject: "Hello {{name}}, welcome aboard", body: "Hi {{name}},\n\nGlad you are here.", channel: "email" });
    expect((await comms.template("welcome"))).toMatchObject({ subject: "Hello {{name}}, welcome aboard" });
    expect((await repos.templates.overrides(TEMPLATES)).welcome).toMatchObject({ subject: "Hello {{name}}, welcome aboard", body: "Hi {{name}},\n\nGlad you are here." });
    expect((await comms.preview("welcome", { name: "Kemi" })).subject).toBe("Hello Kemi, welcome aboard");
    await expect(comms.saveTemplate(ctx(), { key: "welcome", name: "W", subject: "Hi", body: "We will submit your application for you.", channel: "email" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(comms.saveTemplate(ctx(), { key: "made_up", name: "x", subject: "x", body: "x", channel: "email" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(comms.saveTemplate(ctx(), { key: "welcome", name: "W", subject: "Hi", body: "Hello {{ghost}}", channel: "email" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(comms.saveTemplate(ctx(), { key: "welcome", name: "W", subject: "Hi", body: "short", channel: "sms" })).rejects.toMatchObject({ code: "validation_failed" });
    await comms.testSend(ctx(), { key: "welcome", to: "me@example.test" });
    expect(sent).toEqual(["me@example.test"]);
    const none = createSqlCommsOverrides(db as never, repos, () => undefined);
    await expect(none.testSend(ctx(), { key: "welcome", to: "me@example.test" })).rejects.toMatchObject({ code: "conflict" }); // no provider: not faked
    expect(audit).toContain("email.template.save");
  });

  it("rules: cadence and enabled are stored and are what the scheduler loads", async () => {
    const comms = createSqlCommsOverrides(db as never, repos);
    const before = (await comms.rules()).find((r) => r.key === "deadline.before")!;
    expect(before.cadence).toBe(defaultRules()["deadline.before"]!.offsetsDays.join(", "));
    await comms.setRule(ctx(), { key: "deadline.before", cadence: "-21, -7, -2", enabled: true });
    const loaded = (await repos.rules.load())["deadline.before"]!;
    expect(loaded.offsetsDays).toEqual([-21, -7, -2]);
    expect(loaded.catchUpMs).toBe(defaultRules()["deadline.before"]!.catchUpMs); // untouched settings survive an edit
    await comms.setRule(ctx(), { key: "welcome", enabled: false });
    expect((await repos.rules.load()).welcome!.enabled).toBe(false);
    expect((await comms.rules()).find((r) => r.key === "welcome")).toMatchObject({ enabled: false });
    await expect(comms.setRule(ctx(), { key: "deadline.before", cadence: "soon" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(comms.setRule(ctx(), { key: "profile_completion", cadence: "1, 2" })).rejects.toMatchObject({ code: "validation_failed" }); // event-driven
    await expect(comms.setRule(ctx(), { key: "nope", enabled: true })).rejects.toMatchObject({ code: "not_found" });
  });

  it("settings: limits, alert threshold, quiet hours and support details persist where notifications reads them", async () => {
    const comms = createSqlCommsOverrides(db as never, repos);
    expect(await comms.settings()).toMatchObject({ dailySendLimit: DEFAULT_LIMITS.perDay, quietHoursStart: "21:00", quietHoursEnd: "08:00" });
    await comms.saveSettings(ctx(), { dailySendLimit: 400, alertThresholdFailurePct: 15, quietHoursStart: "22:00", quietHoursEnd: "07:00", supportWhatsApp: "+4670000000", supportHours: "Mon-Fri" });
    const live = await repos.settings.load({ limits: DEFAULT_LIMITS, alerts: DEFAULT_ALERTS, quietHours: { ...DEFAULT_QUIET_HOURS }, smsCaps: {} } as NotificationSettings);
    expect(live.limits.perDay).toBe(400); expect(live.alerts.failureRatio).toBeCloseTo(0.15); expect(live.quietHours).toEqual({ startHour: 22, endHour: 7 });
    expect(await comms.settings()).toMatchObject({ dailySendLimit: 400, alertThresholdFailurePct: 15, supportWhatsApp: "+4670000000" });
  });

  it("queue and stats come from deliveries, and only failed or bounced items can be retried", async () => {
    const comms = createSqlCommsOverrides(db as never, repos);
    await db.$executeRawUnsafe("INSERT INTO role (id, key, name, is_system) VALUES (gen_random_uuid(), 'student', 'Student', true) ON CONFLICT (key) DO NOTHING");
    const u = (await db.$queryRawUnsafe<{ id: string }[]>("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), 'kemi@example.test', 'Kemi', 'active', now()) RETURNING id::text AS id"))[0]!.id;
    const ins = async (channel: string, status: string, error?: string) => (await db.$queryRawUnsafe<{ id: string }[]>(
      "INSERT INTO notification_delivery (id, user_id, channel, status, template_key, attempts, error, cost_micros) VALUES (gen_random_uuid(), $1::uuid, $2::channel, $3::delivery_status, 'welcome', 1, $4, $5) RETURNING id::text AS id", u, channel, status, error ?? null, channel === "sms" ? 30000 : null))[0]!.id;
    await ins("email", "sent"); await ins("email", "opened"); const failed = await ins("email", "failed", "provider 500"); await ins("sms", "delivered"); await ins("inapp", "sent");
    const q = await comms.queue();
    expect(q).toHaveLength(4); // in-app is not part of this console
    expect(q.find((x) => x.id === failed)).toMatchObject({ to: "kemi@example.test", templateKey: "welcome", status: "failed", error: "provider 500" });
    expect((await comms.queue({ status: "delivered" })).map((x) => x.status)).toEqual(["delivered", "delivered"]); // opened counts as delivered
    expect((await comms.queue({ channel: "sms" }))).toHaveLength(1);
    expect(await comms.stats()).toMatchObject({ sent: 3, failed: 1, failurePct: 25, smsCostMicroUsd: 30000 });
    const sentId = q.find((x) => x.status === "sent")!.id;
    await expect(comms.retry(ctx(), sentId)).rejects.toMatchObject({ code: "conflict" });
    await expect(comms.retry(ctx(), "00000000-0000-4000-8000-0000000000ff")).rejects.toMatchObject({ code: "not_found" });
    await comms.retry(ctx(), failed);
    const [row] = await db.$queryRawUnsafe<{ status: string; error: string | null; due: boolean }[]>("SELECT status::text, error, (next_attempt_at <= now()) AS due FROM notification_delivery WHERE id = $1::uuid", failed);
    expect(row).toMatchObject({ status: "queued", error: null, due: true }); // retryDue picks it up on the next tick
  });
});
