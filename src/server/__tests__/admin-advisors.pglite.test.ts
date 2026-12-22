// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createSqlAdvisorOverrides, createSqlUserOverrides } from "@/modules/admin";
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
    await adv.addPlanNote(ctx(), { studentId: s1, body: "Wants Sweden, KTH first" });
    expect((await adv.planNotes(s1))[0]).toMatchObject({ body: "Wants Sweden, KTH first" });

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
});
