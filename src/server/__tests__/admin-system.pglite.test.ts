// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createSqlSystemOverrides } from "@/modules/admin";
import { configureSystemSettings, isFeatureEnabled, isMaintenanceMode, getSiteSettings } from "@/modules/_shared/system-settings";
import { createJobRecorder, createSqlRunLog } from "@/inngest/run-log";
import { withSearchPath } from "../db";

/** Flags, site settings and the jobs monitor are persisted, and the things that enforce them read the same rows. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Db = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Db;
const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const audit: string[] = [];
const ctx = () => ({ actor: { userId: ADMIN, roles: ["owner"] }, at: new Date().toISOString(), write: async (a: string) => { audit.push(a); } }) as never;

beforeAll(async () => { pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); db = withSearchPath(pg.client as never, "uniplanr") as never as Db; configureSystemSettings(db); }, 120_000);
afterAll(async () => { configureSystemSettings(null); await pg?.stop(); });

describe("system settings on the real tables", () => {
  it("a flag defaults to its code default, persists, rolls out per user, and the reader sees the change", async () => {
    const sys = createSqlSystemOverrides(db as never);
    expect(await isFeatureEnabled("sms.reminders", "u1")).toBe(true);
    expect((await sys.flags()).map((f) => f.key)).toEqual(["sms.reminders"]);
    await expect(sys.setFlag(ctx(), { key: "chat.streaming", enabled: true, rolloutPct: 100 })).rejects.toMatchObject({ code: "not_found" }); // nothing listens to it: not offered
    await expect(sys.setFlag(ctx(), { key: "sms.reminders", enabled: true, rolloutPct: 120 })).rejects.toMatchObject({ code: "validation_failed" });
    await sys.setFlag(ctx(), { key: "sms.reminders", enabled: false, rolloutPct: 100 });
    expect((await sys.flags())[0]).toMatchObject({ enabled: false });
    expect(await isFeatureEnabled("sms.reminders", "u1")).toBe(false);
    await sys.setFlag(ctx(), { key: "sms.reminders", enabled: true, rolloutPct: 50 });
    const on = (await Promise.all(Array.from({ length: 200 }, (_, i) => isFeatureEnabled("sms.reminders", `user-${i}`)))).filter(Boolean).length;
    expect(on).toBeGreaterThan(60); expect(on).toBeLessThan(140); // about half, stable per user
    expect(await isFeatureEnabled("sms.reminders", "user-7")).toBe(await isFeatureEnabled("sms.reminders", "user-7"));
    expect(await isFeatureEnabled("unknown.flag", "u1")).toBe(false);
    expect(audit).toContain("system.flag.set");
  });

  it("site settings persist and maintenance mode is read by the proxy's reader", async () => {
    const sys = createSqlSystemOverrides(db as never);
    expect((await sys.site()).maintenanceMode).toBe(false);
    expect(await isMaintenanceMode()).toBe(false);
    await sys.saveSite(ctx(), { maintenanceMode: true, supportEmail: "help@example.test" });
    expect(await sys.site()).toMatchObject({ maintenanceMode: true, supportEmail: "help@example.test", siteName: "Uniplanr" });
    expect(await isMaintenanceMode()).toBe(true);
    expect((await getSiteSettings()).supportEmail).toBe("help@example.test");
    await sys.saveSite(ctx(), { maintenanceMode: false });
    expect(await isMaintenanceMode()).toBe(false);
  });

  it("job runs are recorded (ok, skipped, failed) and claims are idempotent across instances", async () => {
    const sys = createSqlSystemOverrides(db as never);
    const record = createJobRecorder(db);
    expect((await sys.jobs()).every((j) => j.status === "queued")).toBe(true); // never run: not invented as ok
    await record("link-health", async () => ({ checked: 3 }));
    await record("deadline-scan", async () => ({ skipped: "already ran for this slot" }));
    await expect(record("budget-rollup", async () => { throw new Error("provider timeout"); })).rejects.toThrow("provider timeout");
    const jobs = Object.fromEntries((await sys.jobs()).map((j) => [j.name, j]));
    expect(jobs["link-health"]).toMatchObject({ status: "ok" });
    expect(jobs["deadline-scan"]).toMatchObject({ status: "ok" });
    expect(jobs["budget-rollup"]).toMatchObject({ status: "failed", error: expect.stringContaining("provider timeout"), retries: 1 });
    expect(jobs["roll-forward"]).toMatchObject({ status: "queued" });
    const a = createSqlRunLog(db), b = createSqlRunLog(db); // two instances
    expect(await a.claim("deadline-scan:2026-12-22T10:00")).toBe(true);
    expect(await b.claim("deadline-scan:2026-12-22T10:00")).toBe(false);
    // finished work stays claimed for good; released work can be claimed again
    await a.complete("deadline-scan:2026-12-22T10:00");
    expect(await b.claim("deadline-scan:2026-12-22T10:00")).toBe(false);
    expect(await a.claim("doc-purge:2026-12-22")).toBe(true);
    await a.release("doc-purge:2026-12-22");
    expect(await b.claim("doc-purge:2026-12-22")).toBe(true);
    // a claim whose holder died is taken over once the lease has passed, but never after completion
    expect(await b.claim("doc-purge:2026-12-22")).toBe(false);
    await db.$executeRawUnsafe("UPDATE job_claim SET claimed_at = now() - interval '31 minutes' WHERE key LIKE 'doc-purge:%'");
    expect(await a.claim("doc-purge:2026-12-22")).toBe(true);
    await a.complete("doc-purge:2026-12-22");
    await db.$executeRawUnsafe("UPDATE job_claim SET claimed_at = now() - interval '2 days'");
    expect(await b.claim("doc-purge:2026-12-22")).toBe(false);
    // a row written before leases existed (plain key, no lease row) still means "done"
    await db.$executeRawUnsafe("INSERT INTO job_claim (key, claimed_at) VALUES ('rollforward:legacy', now() - interval '9 days')");
    expect(await a.claim("rollforward:legacy")).toBe(false);
    // retry needs a trigger (Inngest); without one it says so
    await expect(sys.retryJob(ctx(), "budget-rollup")).rejects.toMatchObject({ code: "conflict" });
    const sent: string[] = [];
    await sys.retryJob(ctx(), "budget-rollup", async (n) => { sent.push(n); });
    expect(sent).toEqual(["budget-rollup"]);
    await expect(sys.retryJob(ctx(), "j3", async () => undefined)).rejects.toMatchObject({ code: "not_found" });
  });
});
