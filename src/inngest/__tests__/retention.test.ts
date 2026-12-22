// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { withSearchPath } from "@/server/db";
import { createEventBus } from "@/server/events";
import { runRetention } from "../jobs";
import { DEFAULT_JOB_CONFIG, createMemoryRunLog, jobConfigFromEnv, type JobPorts } from "../ports";
import { createRetentionPort } from "../retention-sql";

const NOW = new Date("2026-12-22T03:20:00Z");
const ago = (days: number) => new Date(+NOW - days * 86_400_000).toISOString();

type Db = ReturnType<typeof withSearchPath> & { $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T>; $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number> };
let stop: () => Promise<void>; let db: Db;
beforeAll(async () => {
  const pg = await startTestDb(); stop = () => pg.stop();
  await pg.pg.exec("SET search_path = public");
  db = withSearchPath(pg.client as never, "uniplanr") as Db;
}, 120_000);
afterAll(async () => { await stop?.(); });

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = async (table: string) => Number((await db.$queryRawUnsafe<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`))[0]!.n);

describe("retention SQL on a real database", () => {
  it("removes unclaimed anonymous sessions and their chats after 30 days, keeps recent and claimed ones", async () => {
    await db.$executeRawUnsafe(`INSERT INTO app_user (id, email, updated_at) VALUES ($1::uuid, 'owner@example.test', now())`, uuid(900));
    const g = (n: number, created: string, claimed?: string) => db.$executeRawUnsafe(
      `INSERT INTO guest_session (id, token_hash, claimed_by_user_id, expires_at, created_at) VALUES ($1::uuid, $2, $3::uuid, now() + interval '1 day', $4::timestamptz)`, uuid(n), `h${n}`, claimed ?? null, created);
    await g(1, ago(45)); await g(2, ago(5)); await g(3, ago(60), uuid(900));
    const c = (n: number, guest: string | null, user: string | null) => db.$executeRawUnsafe(
      `INSERT INTO conversation (id, user_id, guest_session_id, created_at) VALUES ($1::uuid, $2::uuid, $3::uuid, now())`, uuid(n), user, guest);
    await c(12, uuid(1), null); await c(13, uuid(2), null); await c(14, uuid(3), null);
    const r = await createRetentionPort(db).purgeAnonymousSessions(new Date(ago(30)));
    expect(r).toEqual({ sessions: 1, conversations: 1 });
    const left = await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id::text FROM guest_session ORDER BY id`);
    expect(left.map((x) => x.id)).toEqual([uuid(2), uuid(3)]);
    expect(await count("conversation")).toBe(2); // the recent guest's chat and the claimed guest's chat
  });

  it("removes signed-in chats after 12 months of inactivity, by last message, with their messages", async () => {
    const conv = (n: number, last: string | null, created: string) => db.$executeRawUnsafe(
      `INSERT INTO conversation (id, user_id, last_message_at, created_at) VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz)`, uuid(n), uuid(900), last, created);
    await conv(21, ago(400), ago(500)); // idle 13 months: purge
    await conv(22, ago(10), ago(500)); // old but active lately: keep
    await conv(23, null, ago(380)); // never had a message, created 12.5 months ago: purge
    await conv(24, null, ago(20)); // new: keep
    for (const n of [21, 22]) await db.$executeRawUnsafe(`INSERT INTO message (id, conversation_id, role, content) VALUES ($1::uuid, $2::uuid, 'user', 'hello')`, uuid(n + 100), uuid(n));
    const before = await count("message");
    const removed = await createRetentionPort(db).purgeConversations(new Date(ago(365)));
    expect(removed).toBe(2);
    const ids = (await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id::text FROM conversation WHERE user_id IS NOT NULL ORDER BY id`)).map((x) => x.id);
    expect(ids).toEqual([uuid(22), uuid(24)]);
    expect(await count("message")).toBe(before - 1); // the purged chat's message went with it
  });

  it("deletes audit rows older than 24 months, and the database itself refuses anything younger or any edit", async () => {
    const ins = (action: string, created: string) => db.$executeRawUnsafe(`INSERT INTO audit_log (action, created_at) VALUES ($1, $2::timestamptz)`, action, created);
    await ins("old.one", ago(800)); await ins("old.two", ago(740)); await ins("recent.a", ago(700)); await ins("recent.b", ago(1));
    // the retention port only asks for rows past the cutoff
    expect(await createRetentionPort(db).purgeAuditLogs(new Date(ago(730)))).toBe(2);
    expect((await db.$queryRawUnsafe<{ action: string }[]>(`SELECT action FROM audit_log ORDER BY created_at`)).map((r) => r.action)).toEqual(["recent.a", "recent.b"]);
    // a careless or malicious direct delete of a young row is blocked by the trigger, as is every update
    await expect(db.$executeRawUnsafe(`DELETE FROM audit_log WHERE action = 'recent.a'`)).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe(`DELETE FROM audit_log WHERE created_at > now() - interval '30 days'`)).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe(`UPDATE audit_log SET action = 'x' WHERE action = 'old.two'`)).resolves.toBe(0);
    await expect(db.$executeRawUnsafe(`UPDATE audit_log SET action = 'x' WHERE action = 'recent.b'`)).rejects.toThrow(/append-only/);
    // and a cutoff chosen too young by a bug cannot delete anything the trigger protects
    await expect(createRetentionPort(db).purgeAuditLogs(new Date(ago(10)))).rejects.toThrow(/append-only/);
  });
});

function jobPorts(retention: JobPorts["retention"], over: Partial<JobPorts> = {}): JobPorts {
  return {
    now: () => NOW, runs: createMemoryRunLog(), events: createEventBus(), log: vi.fn(),
    notifications: { scheduleForDeadline: vi.fn(async () => undefined) },
    ingestion: { startIngestion: vi.fn() as never },
    catalog: { listAdmissionPeriods: vi.fn(async () => []), listPortalLinks: vi.fn(async () => []), listScholarshipEditions: vi.fn(async () => []) },
    linkChecker: { check: vi.fn(async () => "ok" as const) }, documents: {}, billing: {},
    config: { ...DEFAULT_JOB_CONFIG }, retention, ...over,
  };
}

describe("retention job", () => {
  const port = () => ({
    purgeAnonymousSessions: vi.fn(async () => ({ sessions: 3, conversations: 2 })),
    purgeConversations: vi.fn(async () => 5),
    purgeAuditLogs: vi.fn(async () => 7),
  });
  it("applies 30 days, 12 months and 24 months to the three purges, once a day", async () => {
    const r = port(); const p = jobPorts(r);
    const out = await runRetention(p);
    expect(out).toMatchObject({ anonymousSessions: 3, anonymousChats: 2, chats: 5, auditRows: 7, failed: [] });
    expect(r.purgeAnonymousSessions).toHaveBeenCalledWith(new Date("2026-11-22T03:20:00Z"));
    expect(r.purgeConversations).toHaveBeenCalledWith(new Date("2025-12-22T03:20:00Z"));
    expect(r.purgeAuditLogs).toHaveBeenCalledWith(new Date("2024-12-22T03:20:00Z"));
    expect(await runRetention(p)).toEqual({ skipped: "already ran today" });
  });
  it("one failing purge does not stop the others and is reported", async () => {
    const r = port(); r.purgeConversations.mockRejectedValueOnce(new Error("db"));
    const p = jobPorts(r);
    const out = await runRetention(p);
    expect(out).toMatchObject({ failed: ["chats"], auditRows: 7, anonymousSessions: 3 });
    expect(p.log).toHaveBeenCalledWith("error", "retention step failed", expect.objectContaining({ step: "chats" }));
  });
  it("skips cleanly without a database, and the audit window cannot be configured below 24 months", async () => {
    expect(await runRetention(jobPorts(undefined))).toMatchObject({ skipped: expect.stringContaining("retention") });
    expect(jobConfigFromEnv({ RETENTION_AUDIT_DAYS: "30" }).auditRetentionDays).toBe(730);
    expect(jobConfigFromEnv({ RETENTION_CHAT_DAYS: "90" }).chatRetentionDays).toBe(90);
    expect(jobConfigFromEnv({}).anonymousSessionRetentionDays).toBe(30);
  });
});
