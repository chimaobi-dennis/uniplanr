// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createSqlDashboardOverrides } from "@/modules/admin";
import { withSearchPath } from "../db";

/** The dashboard tiles are counts over real rows: each seeded row moves exactly the tile it should. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Db = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Db;
const id = async (sql: string, ...v: unknown[]) => (await db.$queryRawUnsafe<{ id: string }[]>(sql, ...v))[0]!.id;

beforeAll(async () => {
  pg = await startTestDb();
  await pg.pg.exec("SET search_path = public");
  db = withSearchPath(pg.client as never, "uniplanr") as never as Db;
}, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("admin dashboard on the real tables", () => {
  it("is all zeros on an empty database (nothing is invented)", async () => {
    const m = await createSqlDashboardOverrides(db as never).metrics();
    expect(m.source).toBe("real");
    expect(m.funnel.map((f) => f.count)).toEqual([0, 0, 0, 0]);
    expect(m).toMatchObject({ mrrMinor: 0, conversionPct: 0, ingestion: { queueSize: 0, staleEditions: 0, failures: 0 }, reminders: { sent: 0, failed: 0 }, backlog: { activeAdvisorAssignments: 0, stuckDeliveries: 0 } });
    expect(m.series).toHaveLength(14);
    expect(m.aiCost.totalMicroUsd).toBe(0);
  });

  it("counts users, subscriptions, ingestion, stale editions, AI spend and deliveries from their tables", async () => {
    await db.$executeRawUnsafe("INSERT INTO role (id, key, name, is_system) VALUES (gen_random_uuid(), 'student', 'Student', true), (gen_random_uuid(), 'support', 'Support', true) ON CONFLICT (key) DO NOTHING");
    const mkUser = async (email: string, role: string) => {
      const u = await id("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email);
      await db.$executeRawUnsafe("INSERT INTO user_role (user_id, role_id) SELECT $1::uuid, id FROM role WHERE key = $2", u, role);
      return u;
    };
    const s1 = await mkUser("s1@example.test", "student"), s2 = await mkUser("s2@example.test", "student"), s3 = await mkUser("s3@example.test", "student");
    await mkUser("staff@example.test", "support"); // staff are not students

    for (const [k, n] of [["free", "Free"], ["pro", "Pro"]] as const) await db.$executeRawUnsafe("INSERT INTO plan (id, key, name, entitlements, updated_at) VALUES (gen_random_uuid(), $1, $2, '{}'::jsonb, now())", k, n);
    await db.$executeRawUnsafe("INSERT INTO plan_price (id, plan_id, interval, currency, amount_minor, active) SELECT gen_random_uuid(), id, 'monthly', 'USD', 1500, true FROM plan WHERE key = 'pro'");
    const pro = await id("SELECT id::text AS id FROM plan WHERE key = 'pro'");
    await db.$executeRawUnsafe("INSERT INTO subscription (id, user_id, plan_id, status, source, period_kind, current_period_end, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'active', 'paid', 'monthly', now() + interval '10 days', now())", s1, pro);
    // an expired one and an admin grant do not count towards MRR
    await db.$executeRawUnsafe("INSERT INTO subscription (id, user_id, plan_id, status, source, period_kind, current_period_end, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'active', 'paid', 'monthly', now() - interval '1 day', now())", s2, pro);
    await db.$executeRawUnsafe("INSERT INTO subscription (id, user_id, plan_id, status, source, period_kind, current_period_end, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'active', 'admin_grant', NULL, now() + interval '10 days', now())", s3, pro);

    await db.$executeRawUnsafe("INSERT INTO conversation (id, user_id) VALUES (gen_random_uuid(), $1::uuid), (gen_random_uuid(), $1::uuid), (gen_random_uuid(), $2::uuid)", s1, s2);
    await db.$executeRawUnsafe("INSERT INTO student_profile (id, user_id, version, is_active, completeness, data) VALUES (gen_random_uuid(), $1::uuid, 1, true, 80, '{}'::jsonb)", s1);

    await db.$executeRawUnsafe("INSERT INTO ingestion_job (id, kind, status) VALUES (gen_random_uuid(), 'csv', 'failed'), (gen_random_uuid(), 'csv', 'succeeded')");
    await db.$executeRawUnsafe("INSERT INTO ingestion_review_item (id, kind, status, proposed, anomalies) VALUES (gen_random_uuid(), 'new', 'pending', '{}'::jsonb, '{}'), (gen_random_uuid(), 'new', 'accepted', '{}'::jsonb, '{}')");

    const uni = await id("INSERT INTO university (id, slug, name, country_code, updated_at) VALUES (gen_random_uuid(), 'uni-a', 'Uni A', 'SE', now()) RETURNING id::text AS id");
    const prog = await id("INSERT INTO program (id, slug, university_id, name, normalised_name, fields, keywords, legacy_ids, updated_at) VALUES (gen_random_uuid(), 'p-a', $1::uuid, 'P A', 'p a', '{}', '{}', '{}', now()) RETURNING id::text AS id", uni);
    let year = 2030;
    const edition = (status: string, review: string, verified: string | null) => db.$executeRawUnsafe(
      "INSERT INTO program_edition (id, program_id, academic_year, intake_term, status, review_status, verified_at, needs_verification, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2, 'autumn', $3::edition_status, $4::review_status, $5::timestamptz, '{}', now())",
      prog, year++, status, review, verified);
    await edition("open", "published", null); // stale: never verified
    await edition("open", "published", new Date(Date.now() - 200 * 86_400_000).toISOString()); // stale: too old
    await edition("open", "published", new Date().toISOString()); // fresh
    await edition("archived", "published", null); // not live
    await edition("open", "draft", null); // not published

    await db.$executeRawUnsafe("INSERT INTO ai_usage (user_id, task_key, plan_key, cost_micros) VALUES ($1::uuid, 'chat.reply', 'pro', 4000), ($1::uuid, 'chat.reply', 'pro', 1000), ($2::uuid, 'chat.reply', 'free', 500)", s1, s2);
    for (const [ch, st] of [["email", "sent"], ["email", "failed"], ["sms", "delivered"], ["sms", "bounced"], ["email", "queued"]] as const) {
      await db.$executeRawUnsafe(`INSERT INTO notification_delivery (id, user_id, channel, status, queued_at) VALUES (gen_random_uuid(), $1::uuid, $2::channel, $3::delivery_status, ${st === "queued" ? "now() - interval '3 hours'" : "now()"})`, s1, ch, st);
    }

    const m = await createSqlDashboardOverrides(db as never).metrics();
    expect(m.funnel).toEqual([{ stage: "Students registered", count: 3 }, { stage: "Started a chat", count: 2 }, { stage: "Profile 60%+ complete", count: 1 }, { stage: "On a paid plan", count: 2 }]);
    expect(m).toMatchObject({ mrrMinor: 1500, currency: "USD" }); // only the live paid monthly subscription
    expect(m.conversionPct).toBeCloseTo(66.7, 1);
    expect(m.aiCost).toMatchObject({ totalMicroUsd: 5500, perPlan: { pro: 5000, free: 500 }, perActiveUserMicroUsd: 2750 });
    expect(m.ingestion).toEqual({ queueSize: 1, staleEditions: 2, failures: 1 });
    expect(m.reminders).toEqual({ sent: 2, failed: 2, sms: { sent: 1, failed: 1 } });
    expect(m.backlog.stuckDeliveries).toBe(1);
    expect(m.series.reduce((a, d) => a + d.signups, 0)).toBe(4); // every user (students and staff) registered today
  });
});
