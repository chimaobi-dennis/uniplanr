// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { PROFILE_COMPLETE_SCORE, activityContext, loadLifecycleSignals } from "@/modules/notifications";
import { withSearchPath } from "../db";

/** The lifecycle emails (profile nudge, abandoned application, unpaid order, recommendations) run on signals read from the tables that own them. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Raw = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Raw;
const NOW = new Date("2026-12-22T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const id = async (sql: string, ...v: unknown[]) => (await db.$queryRawUnsafe<{ id: string }[]>(sql, ...v))[0]!.id;

beforeAll(async () => { pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); db = withSearchPath(pg.client as never, "uniplanr") as never as Raw; }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("lifecycle signals", () => {
  it("come from profiles, portal clicks, saved programmes and orders; nothing is invented for users with no data", async () => {
    const mk = (email: string) => id("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email);
    const [full, partial, nothing, payer] = [await mk("full@example.test"), await mk("partial@example.test"), await mk("nothing@example.test"), await mk("payer@example.test")];
    await db.$executeRawUnsafe("INSERT INTO student_profile (id, user_id, version, is_active, completeness, data) VALUES (gen_random_uuid(), $1::uuid, 1, false, 10, '{}'::jsonb), (gen_random_uuid(), $1::uuid, 2, true, $3, '{}'::jsonb), (gen_random_uuid(), $2::uuid, 1, true, $4, '{}'::jsonb)", full, partial, PROFILE_COMPLETE_SCORE, PROFILE_COMPLETE_SCORE - 1);

    const uni = await id("INSERT INTO university (id, slug, name, country_code, updated_at) VALUES (gen_random_uuid(), 'u', 'U', 'SE', now()) RETURNING id::text AS id");
    const prog = await id("INSERT INTO program (id, slug, university_id, name, normalised_name, fields, keywords, legacy_ids, updated_at) VALUES (gen_random_uuid(), 'p', $1::uuid, 'P', 'p', '{}', '{}', '{}', now()) RETURNING id::text AS id", uni);
    const ed = (year: number) => id("INSERT INTO program_edition (id, program_id, academic_year, intake_term, status, review_status, needs_verification, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2, 'autumn', 'open', 'published', '{}', now()) RETURNING id::text AS id", prog, year);
    const [e1, e2, e3] = [await ed(2030), await ed(2031), await ed(2032)];
    const guide = await id("INSERT INTO guide (id, user_id, updated_at) VALUES (gen_random_uuid(), $1::uuid, now()) RETURNING id::text AS id", full);
    // full: clicked e1 (confirmed adding it), e2 (not confirmed), 20 days ago e3 (too old to count)
    await db.$executeRawUnsafe("INSERT INTO guide_programme (id, guide_id, edition_id, rank, added_to_portal_at, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 1, now(), now())", guide, e1);
    await db.$executeRawUnsafe("INSERT INTO portal_click (id, edition_id, user_id, outcome, created_at) VALUES (gen_random_uuid(), $1::uuid, $4::uuid, 'redirected', $5::timestamptz), (gen_random_uuid(), $2::uuid, $4::uuid, 'redirected', $6::timestamptz), (gen_random_uuid(), $3::uuid, $4::uuid, 'redirected', $7::timestamptz)", e1, e2, e3, full, daysAgo(5), daysAgo(3), daysAgo(20));
    // partial: only saved a programme; a fallback search (never reached the portal) is not an abandoned application
    await db.$executeRawUnsafe("INSERT INTO saved_program (id, user_id, edition_id, created_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::timestamptz)", partial, e1, daysAgo(2));
    await db.$executeRawUnsafe("INSERT INTO portal_click (id, edition_id, user_id, outcome, created_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'fallback_search', $3::timestamptz)", e2, partial, daysAgo(1));
    // payer: an old pending order, a newer pending order, no paid order; and "full" has a pending order they later paid
    const order = (u: string, status: string, ago: number, key: string) => db.$executeRawUnsafe("INSERT INTO payment_order (id, user_id, status, amount_minor, currency, idempotency_key, created_at, updated_at) VALUES (gen_random_uuid(), $1::uuid, $2::order_status, 900, 'USD', $3, $4::timestamptz, now())", u, status, key, daysAgo(ago));
    await order(payer, "pending", 6, "k1"); await order(payer, "pending", 2, "k2"); await order(payer, "pending", 30, "k0-too-old");
    await order(full, "pending", 4, "k3"); await order(full, "paid", 3, "k4");

    const s = await loadLifecycleSignals(db, [full, partial, nothing, payer], NOW);
    expect(s.get(full)).toMatchObject({ profileComplete: true }); // newest active profile counts, not the old inactive one
    expect(s.get(full)!.abandonedAt?.toISOString()).toBe(daysAgo(3)); // e2 only: e1 was confirmed, e3 is outside the window
    expect(s.get(full)!.paymentPendingSince).toBeUndefined(); // paid since
    expect(s.get(full)!.lastProgrammeViewedAt?.toISOString()).toBe(daysAgo(3));
    expect(s.get(partial)).toMatchObject({ profileComplete: false });
    expect(s.get(partial)!.abandonedAt).toBeUndefined();
    expect(s.get(partial)!.lastProgrammeViewedAt?.toISOString()).toBe(daysAgo(1));
    expect(s.get(nothing)).toEqual({ profileComplete: false }); // no profile, no clicks, no orders
    expect(s.get(payer)!.paymentPendingSince?.toISOString()).toBe(daysAgo(6)); // oldest pending in the window
    expect(await loadLifecycleSignals(db, [], NOW)).toEqual(new Map());

    const ctx = activityContext({ id: payer, createdAt: new Date(daysAgo(40)), emailVerifiedAt: null, lastActiveAt: new Date(daysAgo(1)) }, s.get(payer)!);
    expect(ctx).toMatchObject({ userId: payer, emailVerified: false, profileComplete: false });
    expect(ctx.paymentPendingSince?.toISOString()).toBe(daysAgo(6));
  });
});
