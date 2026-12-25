// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createSqlAdvisorOverrides, createSqlUserOverrides } from "@/modules/admin";
import { readFileSync } from "node:fs";
import path from "node:path";
import { withSearchPath } from "../db";

/** The advisor workspace on the real tables: assignments, thread, SLA, milestone, notes, portal revocation. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Db = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Db;
const id = async (sql: string, ...v: unknown[]) => (await db.$queryRawUnsafe<{ id: string }[]>(sql, ...v))[0]!.id;
const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const writes: string[] = [];
const ctx = (userId = ADMIN, roles = ["admin"]) => ({ actor: { userId, roles }, at: new Date().toISOString(), write: async (a: string, t: { type: string; id: string }, c?: { after?: unknown }) => { writes.push(a); await db.$executeRawUnsafe("INSERT INTO audit_log (action, target_type, target_id, after) VALUES ($1, $2, $3, $4::jsonb)", a, t.type, t.id, JSON.stringify(c?.after ?? null)); }, sensitiveRead: async (a: string) => { writes.push(a); } }) as never;

beforeAll(async () => { pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); db = withSearchPath(pg.client as never, "uniplanr") as never as Db; }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("admin advisors on the real tables", () => {
  it("assign, auto-assign by load, reassign (revokes shared portal access), thread, SLA, milestone and notes", async () => {
    await db.$executeRawUnsafe("INSERT INTO role (id, key, name, is_system) VALUES (gen_random_uuid(), 'student', 'Student', true), (gen_random_uuid(), 'advisor', 'Advisor', true) ON CONFLICT (key) DO NOTHING");
    const mk = async (email: string, role: string) => {
      const u = await id("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email);
      await db.$executeRawUnsafe("INSERT INTO user_role (user_id, role_id) SELECT $1::uuid, id FROM role WHERE key = $2", u, role);
      return u;
    };
    const a1 = await mk("adv1@example.test", "advisor"), a2 = await mk("adv2@example.test", "advisor");
    const s1 = await mk("stu1@example.test", "student"), s2 = await mk("stu2@example.test", "student");
    const users = createSqlUserOverrides(db as never);
    const adv = createSqlAdvisorOverrides(db as never, () => users as never, () => ({}));

    expect((await adv.advisors()).map((a) => a.id).sort()).toEqual([a1, a2].sort());
    await adv.assign(ctx(), { studentId: s1, advisorId: a1, reason: "first assignment" });
    await adv.assign(ctx(), { studentId: s2, advisorId: "auto" }); // a2 has no load, a1 has one
    expect((await adv.all()).map((r) => [r.studentId, r.advisorId]).sort()).toEqual([[s1, a1], [s2, a2]].sort());
    expect((await adv.assignedTo(a1)).map((r) => r.studentId)).toEqual([s1]); // an advisor sees only their own students
    await expect(adv.assign(ctx(), { studentId: s1, advisorId: s2 })).rejects.toMatchObject({ code: "validation_failed" }); // a student is not an advisor
    await expect(adv.assign(ctx(), { studentId: "usr_195", advisorId: a1 })).rejects.toMatchObject({ code: "not_found" });

    // a student writes; nobody answers: SLA clock starts from that message
    const thread = await id("INSERT INTO thread (id, student_id, advisor_id) VALUES (gen_random_uuid(), $1::uuid, $2::uuid) RETURNING id::text AS id", s1, a1);
    await db.$executeRawUnsafe("INSERT INTO thread_message (id, thread_id, sender_id, sender_role, body, created_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'student', 'Help with my CV', now() - interval '60 hours')", thread, s1);
    const [row] = await adv.assignedTo(a1);
    expect(Date.parse(row!.slaDueAt!)).toBeLessThan(Date.now()); // 60h old, 48h SLA: overdue
    expect((await adv.workload()).find((w) => w.advisor.id === a1)).toMatchObject({ assigned: 1, overdue: 1 });
    await adv.markThreadRead(ctx(), s1);
    expect((await adv.thread(s1))[0]).toMatchObject({ from: "student", body: "Help with my CV" });
    expect((await adv.thread(s1))[0]!.readAt).toBeTruthy();
    await adv.reply(ctx(a1, ["advisor"]), { studentId: s1, body: "Sent you a checklist" });
    expect((await adv.thread(s1)).map((m) => m.from)).toEqual(["student", "advisor"]);
    expect((await adv.assignedTo(a1))[0]!.slaDueAt).toBeNull(); // answered

    await adv.setMilestone(ctx(), { studentId: s1, milestone: "documents" });
    expect((await adv.assignedTo(a1))[0]!.milestone).toBe("documents");
    await expect(adv.setMilestone(ctx(), { studentId: "00000000-0000-4000-8000-0000000000b9", milestone: "visa" })).rejects.toMatchObject({ code: "not_found" });
    // plan notes live in staff_note; the audit row carries the note id only, never the text
    const n1 = await adv.addPlanNote(ctx(), { studentId: s1, body: "Wants Sweden, KTH first" }); // actor is not a user row: kept as text
    const n2 = await adv.addPlanNote(ctx(a1, ["advisor"]), { studentId: s1, body: "CV reviewed" });
    expect(n1.id).toMatch(/^[0-9a-f-]{36}$/);
    const notes = await adv.planNotes(s1);
    expect(notes.map((n) => [n.id, n.userId, n.authorId, n.body, n.internal])).toEqual([[n2.id, s1, a1, "CV reviewed", true], [n1.id, s1, ADMIN, "Wants Sweden, KTH first", true]]); // newest first
    expect(await db.$queryRawUnsafe("SELECT author_id::text, author_ref, kind FROM staff_note WHERE id = $1::uuid", n1.id)).toEqual([{ author_id: null, author_ref: ADMIN, kind: "plan" }]);
    expect(await db.$queryRawUnsafe("SELECT author_id::text, author_ref, kind FROM staff_note WHERE id = $1::uuid", n2.id)).toEqual([{ author_id: a1, author_ref: null, kind: "plan" }]);
    expect(await db.$queryRawUnsafe("SELECT after FROM audit_log WHERE action = 'advisors.plan_note.add' ORDER BY id")).toEqual([{ after: { noteId: n1.id } }, { after: { noteId: n2.id } }]);
    expect(await adv.planNotes(s2)).toEqual([]);
    expect((await users.detail(s1)).notes).toEqual([]); // a plan note is not a user-page note
    await expect(adv.addPlanNote(ctx(), { studentId: "00000000-0000-4000-8000-0000000000b9", body: "x" })).rejects.toMatchObject({ code: "not_found" });
    await db.$executeRawUnsafe("UPDATE staff_note SET deleted_at = now() WHERE id = $1::uuid", n2.id);
    expect((await adv.planNotes(s1)).map((n) => n.id)).toEqual([n1.id]); // a removed note is not listed
    await expect(db.$executeRawUnsafe("INSERT INTO staff_note (subject_user_id, kind, body) VALUES ($1::uuid, 'other', 'x')", s1)).rejects.toThrow(); // only plan | user

    // shared portal access is revoked when the advisor changes, and the new advisor inherits the milestone but not the login
    await db.$executeRawUnsafe("INSERT INTO portal_access (id, student_id, advisor_id, ciphertext, key_id, expires_at, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, '\\x00'::bytea, 'k1', now() + interval '7 days', now())", s1, a1);
    expect((await adv.portalInfo(s1))?.revoked).toBe(false);
    await adv.assign(ctx(), { studentId: s1, advisorId: a2, reason: "rebalancing" });
    expect((await adv.portalInfo(s1))?.revoked).toBe(true);
    expect((await adv.assignedTo(a2)).find((r) => r.studentId === s1)?.milestone).toBe("documents");
    expect(await adv.assignedTo(a1)).toEqual([]);
    // the reveal is refused, not faked, when no vault is connected
    await expect(adv.revealPortalAccess(ctx(), { studentId: s1, reason: "needs to submit" })).rejects.toMatchObject({ code: "conflict" });
    expect(writes).toContain("advisors.assign");
  });

  it("notes outlive the audit rows, follow the user on deletion, and keep the note when its author is deleted", async () => {
    const mk = (email: string) => id("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email);
    const student = await mk("gone-student@example.test"), author = await mk("gone-author@example.test");
    const users = createSqlUserOverrides(db as never);
    const adv = createSqlAdvisorOverrides(db as never, () => users as never, () => ({}));
    const plan = await adv.addPlanNote(ctx(author, ["advisor"]), { studentId: student, body: "plan text" });
    const note = await users.addNote(ctx(author, ["support"]), { userId: student, body: "user text" });
    expect((await users.detail(student)).notes).toMatchObject([{ id: note.id, userId: student, authorId: author, body: "user text", internal: true }]);
    expect(await db.$queryRawUnsafe("SELECT after FROM audit_log WHERE action = 'users.note.add' AND target_id = $1", student)).toEqual([{ after: { noteId: note.id } }]);
    await db.$executeRawUnsafe("DELETE FROM app_user WHERE id = $1::uuid", author); // author erased: the note stays, unattributed
    expect((await adv.planNotes(student)).map((n) => [n.id, n.authorId])).toEqual([[plan.id, ""]]);
    await db.$executeRawUnsafe("DELETE FROM app_user WHERE id = $1::uuid", student); // subject erased: their notes go with them
    expect(await db.$queryRawUnsafe("SELECT count(*)::int AS n FROM staff_note WHERE id IN ($1::uuid, $2::uuid)", plan.id, note.id)).toEqual([{ n: 0 }]);
  });

  it("the migration's backfill copies old audit-log notes once, keeps their time, and skips empty text and missing users", async () => {
    const sql = readFileSync(path.resolve(process.cwd(), "prisma/migrations/20261222001500_staff_note/migration.sql"), "utf8");
    const backfill = sql.split(/;\s*\n/).map((x) => x.replace(/^(\s*--.*\n)+/, "").trim()).filter((x) => x.startsWith('INSERT INTO "staff_note"'));
    expect(backfill).toHaveLength(2);
    const run = async () => { let n = 0; for (const stmt of backfill) n += await db.$executeRawUnsafe(stmt); return n; };
    expect(await run()).toBe(0); // nothing to copy: the notes written above carry a note id, not text

    const mk = (email: string) => id("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email);
    const student = await mk("old-notes@example.test"), staff = await mk("old-staff@example.test");
    const GONE = "00000000-0000-4000-8000-0000000000c7";
    const old = (action: string, target: string, after: unknown, at: string, actorId: string | null, actorRef: string | null) =>
      db.$executeRawUnsafe("INSERT INTO audit_log (action, target_type, target_id, after, created_at, actor_id, actor_ref) VALUES ($1, 'user', $2, $3::jsonb, $4::timestamptz, $5::uuid, $6)", action, target, JSON.stringify(after), at, actorId, actorRef);
    await old("advisors.plan_note.add", student, { body: "old plan note" }, "2025-03-01T10:00:00Z", staff, staff);
    await old("advisors.plan_note.add", student, { body: "by the env owner" }, "2025-03-02T10:00:00Z", null, "owner-env");
    await old("advisors.plan_note.add", student, { body: "author since deleted" }, "2025-03-03T10:00:00Z", GONE, GONE);
    await old("users.note.add", student, { body: "old user note" }, "2025-04-01T10:00:00Z", staff, staff);
    await old("users.note.add", student, { body: "   " }, "2025-04-02T10:00:00Z", staff, staff); // empty
    await old("users.note.add", student, { noteId: "note_1" }, "2025-04-03T10:00:00Z", staff, staff); // no text
    await old("users.note.add", student, null, "2025-04-04T10:00:00Z", staff, staff);
    await old("users.note.add", GONE, { body: "about a deleted user" }, "2025-04-05T10:00:00Z", staff, staff);
    await old("users.note.add", "usr_195", { body: "about a fixture id" }, "2025-04-06T10:00:00Z", staff, staff);
    await old("users.plan.change", student, { body: "not a note" }, "2025-04-07T10:00:00Z", staff, staff);
    const auditBefore = await db.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM audit_log");

    expect(await run()).toBe(4);
    expect(await run()).toBe(0); // running it again copies nothing twice
    const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT kind, body, author_id::text, author_ref, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, (updated_at = created_at) AS same, deleted_at
      FROM staff_note WHERE subject_user_id = $1::uuid ORDER BY created_at`, student);
    expect(rows).toEqual([
      { kind: "plan", body: "old plan note", author_id: staff, author_ref: null, at: "2025-03-01T10:00:00Z", same: true, deleted_at: null },
      { kind: "plan", body: "by the env owner", author_id: null, author_ref: "owner-env", at: "2025-03-02T10:00:00Z", same: true, deleted_at: null },
      { kind: "plan", body: "author since deleted", author_id: null, author_ref: GONE, at: "2025-03-03T10:00:00Z", same: true, deleted_at: null },
      { kind: "user", body: "old user note", author_id: staff, author_ref: null, at: "2025-04-01T10:00:00Z", same: true, deleted_at: null },
    ]);
    expect(await db.$queryRawUnsafe("SELECT count(*)::int AS n FROM audit_log")).toEqual(auditBefore); // purely additive
    // the services read the copied notes, newest first, in the shape the pages use
    const users = createSqlUserOverrides(db as never);
    const adv = createSqlAdvisorOverrides(db as never, () => users as never, () => ({}));
    expect((await adv.planNotes(student)).map((n) => [n.body, n.authorId, n.at])).toEqual([["author since deleted", GONE, "2025-03-03T10:00:00.000Z"], ["by the env owner", "owner-env", "2025-03-02T10:00:00.000Z"], ["old plan note", staff, "2025-03-01T10:00:00.000Z"]]);
    expect((await users.detail(student)).notes.map((n) => n.body)).toEqual(["old user note"]);
  });
});
