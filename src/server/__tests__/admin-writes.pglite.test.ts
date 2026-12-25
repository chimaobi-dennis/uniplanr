import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createAuditWriter, createSqlAuditStore, createSqlBillingOverrides, createSqlUserOverrides } from "@/modules/admin";
import { withSearchPath } from "../db";

/**
 * The admin Users console and coupons on real tables with uuid ids, on the pooler-like search_path (a bare search_path = public connection).
 * Every write an owner can make from these pages runs once; none may throw an unexpected error.
 */
let pg: Awaited<ReturnType<typeof startTestDb>>;
const OWNER = "00000000-0000-4000-8000-0000000000a1";
const raw = () => pg.client as unknown as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<Record<string, unknown>[]>; $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number> };

beforeAll(async () => { pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("admin writes on the real tables", () => {
  it("users: list, detail, note, grant, plan, suspend and restore, roles, force logout, impersonate, export", async () => {
    const db = withSearchPath(pg.client as never, "uniplanr") as never as Parameters<typeof createSqlUserOverrides>[0];
    const audit = createAuditWriter(createSqlAuditStore(db), () => new Date().toISOString());
    const calls: string[] = [];
    const accounts = {
      setUserRoles: async (id: string, roles: string[]) => { calls.push(`roles:${id}:${roles.join(",")}`); },
      forceLogout: async (id: string) => { calls.push(`logout:${id}`); },
      startImpersonation: async (i: { targetUserId: string; reason: string; ttlMinutes?: number }) => { calls.push(`imp:${i.targetUserId}:${i.ttlMinutes}`); return { expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() }; },
      endImpersonation: async () => { calls.push("imp-end"); },
    };
    const billing = { grantPlanTime: async (id: string, plan: string, days: number) => { calls.push(`plan:${id}:${plan}:${days}`); } };
    const users = createSqlUserOverrides(db, () => ({ accounts, billing } as never));
    await db.$executeRawUnsafe("INSERT INTO role (id, key, name, is_system) VALUES (gen_random_uuid(), 'student', 'Student', true) ON CONFLICT (key) DO NOTHING");
    const sid = (await db.$queryRawUnsafe<{ id: string }[]>("INSERT INTO app_user (id, email, name, status, country, updated_at) VALUES (gen_random_uuid(), 'student1@example.test', 'Student One', 'active', 'NG', now()) RETURNING id::text AS id"))[0]!.id;
    await db.$executeRawUnsafe("INSERT INTO user_role (user_id, role_id) SELECT $1::uuid, id FROM role WHERE key = 'student'", sid);
    const ctx = { actor: { userId: OWNER, roles: ["owner"] }, at: new Date().toISOString(), write: (a: string, t: { type: string; id: string }, c?: { before?: unknown; after?: unknown }, r?: string) => audit.record({ actorId: OWNER, action: a, target: t, before: c?.before, after: c?.after, reason: r }).then(() => undefined), sensitiveRead: async () => undefined } as never;

    const page = await users.list({ q: "student1" });
    expect(page.items.map((u) => u.id)).toEqual([sid]);
    expect(page.items[0]).toMatchObject({ email: "student1@example.test", roles: ["student"], plan: "free", status: "active" });
    expect((await users.list({ role: "student", country: "NG", plan: "free" })).total).toBe(1);
    expect((await users.list({ plan: "pro" })).total).toBe(0);
    await expect(users.get("usr_195")).rejects.toMatchObject({ code: "not_found" }); // a fixture id is a clean not-found, never a database error

    await users.addNote(ctx, { userId: sid, body: "called the student" });
    await users.grant(ctx, { userId: sid, kind: "document_slots", amount: 3, reason: "compensation" });
    await users.grant(ctx, { userId: sid, kind: "ai_budget", amount: 500000, reason: "compensation" });
    await users.setPlan(ctx, { userId: sid, plan: "pro", reason: "legacy student" });
    const d = await users.detail(sid);
    expect(d.notes).toMatchObject([{ userId: sid, authorId: OWNER, body: "called the student", internal: true }]);
    // the note's text is in staff_note; the audit row names the note and nothing more
    expect(await db.$queryRawUnsafe("SELECT after FROM audit_log WHERE action = 'users.note.add' AND target_id = $1", sid)).toEqual([{ after: { noteId: d.notes[0]!.id } }]);
    expect(d.grants.length).toBe(2);
    await users.revokeGrant(ctx, { userId: sid, grantId: d.grants[0]!.id, reason: "given in error" });
    expect((await users.detail(sid)).grants.some((g) => g.revokedAt)).toBe(true);

    await users.setStatus(ctx, { userId: sid, status: "suspended", reason: "abuse report" });
    expect((await users.get(sid)).status).toBe("suspended");
    await users.setStatus(ctx, { userId: sid, status: "active", reason: "cleared after review" });
    expect((await users.get(sid)).status).toBe("active");
    await users.changeRoles(ctx, { userId: sid, roles: ["student", "advisor"], reason: "also advises" });
    await users.forceLogout(ctx, { userId: sid, reason: "takeover" });
    const imp = await users.startImpersonation(ctx, { targetId: sid, reason: "support case", minutes: 999 });
    expect(Date.parse(imp.expiresAt)).toBeGreaterThan(Date.now());
    expect(calls).toEqual([`plan:${sid}:pro:30`, `roles:${sid}:student,advisor`, `logout:${sid}`, `imp:${sid}:30`]); // the time limit is capped at 30 minutes
    await users.endImpersonation(ctx);

    const csv = await users.export(ctx, { filter: {}, columns: ["id", "email", "plan"], format: "csv" });
    expect(csv.body).toContain(sid);
    expect(await users.gdprQueue()).toEqual([]);
    await expect(users.merge()).rejects.toMatchObject({ code: "conflict" });
    await expect(users.setStatus(ctx, { userId: "usr_195", status: "suspended", reason: "no such user" })).rejects.toMatchObject({ code: "not_found" });

    // Everything above was audited, in one verifiable chain.
    const actions = (await db.$queryRawUnsafe<{ action: string }[]>("SELECT action FROM audit_log ORDER BY id")).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["users.note.add", "users.grant.create", "users.plan.change", "users.suspend", "users.reactivate", "roles.assign", "users.force_logout", "users.impersonate.start", "users.impersonate.end"]));
    expect(await audit.verify()).toBe(true);
  }, 120_000);

  it("coupons: create and update on the real table", async () => {
    const db = withSearchPath(pg.client as never, "uniplanr") as never as Parameters<typeof createSqlBillingOverrides>[0];
    const audit = createAuditWriter(createSqlAuditStore(db), () => new Date().toISOString());
    const ctx = { actor: { userId: OWNER, roles: ["owner"] }, at: new Date().toISOString(), write: (a: string, t: { type: string; id: string }, c?: { before?: unknown; after?: unknown }) => audit.record({ actorId: OWNER, action: a, target: t, before: c?.before, after: c?.after }).then(() => undefined) } as never;
    const b = createSqlBillingOverrides(db);
    await b.saveCoupon(ctx, { code: "welcome10", percentOff: 10, maxRedemptions: 100, expiresAt: null, plans: ["pro"], active: true });
    await b.saveCoupon(ctx, { code: "WELCOME10", percentOff: 15, maxRedemptions: null, expiresAt: "2030-01-01T00:00:00.000Z", plans: ["pro", "premium"], active: true });
    const all = await b.coupons();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ code: "WELCOME10", percentOff: 15, plans: ["pro", "premium"], redeemed: 0 });
    await expect(b.saveCoupon(ctx, { code: "X", percentOff: 0, maxRedemptions: null, expiresAt: null, plans: [], active: true })).rejects.toMatchObject({ code: "validation_failed" });
  }, 60_000);
});
