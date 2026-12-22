// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { configureAdmin, createAdminRuntime, getAdminRuntime, billingReads, resetAdminRuntime } from "@/modules/admin";
import { createBillingReal, createPrismaRuntime, getBillingRuntime, setBillingRuntime } from "@/modules/billing";
import { withSearchPath } from "../db";

/** Admin Plans, Payments and refunds on the real tables, on the pooler-like search_path. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
const OWNER = "00000000-0000-4000-8000-0000000000a1";
let ctx: never;
const writes: { action: string }[] = [];

beforeAll(async () => {
  pg = await startTestDb();
  await pg.pg.exec("SET search_path = public");
  const db = withSearchPath(pg.client as never, "uniplanr") as never as { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
  const ent = (n: number | null) => JSON.stringify({ documents: { perPeriod: n, starter: 0, revisions: 2 }, sms: { monthlyCap: 5 }, aiBudgetMicros: 1_000_000, scholarships: "full", advisor: false, documentReview: false });
  for (const [k, n, e] of [["free", "Free", ent(0)], ["pro", "Pro", ent(5)], ["premium", "Premium", ent(null)]] as const) {
    await db.$executeRawUnsafe("INSERT INTO plan (id, key, name, entitlements, updated_at) VALUES (gen_random_uuid(), $1, $2, $3::jsonb, now())", k, n, e);
  }
  await db.$executeRawUnsafe("INSERT INTO plan_price (id, plan_id, interval, currency, amount_minor, active) SELECT gen_random_uuid(), id, 'monthly', 'USD', 1500, true FROM plan WHERE key = 'pro'");
  await db.$executeRawUnsafe("INSERT INTO plan_price (id, plan_id, interval, currency, amount_minor, active) SELECT gen_random_uuid(), id, 'season_pass', 'USD', 6000, true FROM plan WHERE key = 'pro'");
  const user = (await db.$queryRawUnsafe<{ id: string }[]>("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), 'payer@example.test', 'Payer', 'active', now()) RETURNING id::text AS id"))[0]!.id;
  setBillingRuntime(createPrismaRuntime(pg.client as never));
  const rt = getBillingRuntime();
  const planId = (await db.$queryRawUnsafe<{ id: string }[]>("SELECT id::text AS id FROM plan WHERE key = 'pro'"))[0]!.id;
  void planId;
  await rt.stores.orders.put({ id: crypto.randomUUID(), userId: user, plan: "pro", period: "monthly", provider: "stripe", providerRef: "pi_1", status: "paid", amountMinor: 1500, currency: "USD", country: "NG", idempotencyKey: "k1", refundedMinor: 0, flags: [], createdAt: new Date(), paidAt: new Date() });
  await rt.stores.orders.put({ id: crypto.randomUUID(), userId: user, plan: "pro", period: "monthly", provider: "paystack", status: "failed", amountMinor: 1500, currency: "USD", country: "NG", idempotencyKey: "k2", refundedMinor: 0, flags: [], createdAt: new Date() });
  resetAdminRuntime(createAdminRuntime({ users: 3, getSession: async () => null }));
  const res = await configureAdmin({ db, apis: { billing: createBillingReal() } });
  expect(res.ports).toContain("billing");
  ctx = { actor: { userId: OWNER, roles: ["owner"] }, at: new Date().toISOString(), write: async (action: string) => { writes.push({ action }); } } as never;
}, 120_000);
afterAll(async () => { setBillingRuntime(null); await pg?.stop(); });

describe("admin billing on the real tables", () => {
  it("plans come from the database, are badged real, and an edit persists with an audit entry", async () => {
    const rt = getAdminRuntime();
    expect(billingReads(rt).source).toBe("real"); // plans, orders and provider settings all come from the database
    const plans = await billingReads(rt).plans();
    expect(plans.map((p) => p.key)).toEqual(["free", "pro", "premium"]);
    expect(plans.find((p) => p.key === "pro")).toMatchObject({ monthlyMinor: 1500, seasonMinor: 6000, currency: "USD", documentsPerPeriod: 5 });
    await rt.billing.updatePlan(ctx, { key: "pro", patch: { monthlyMinor: 2000, documentsPerPeriod: 8, aiBudgetMicroUsd: 2_000_000 }, reason: "Price review" });
    const after = (await billingReads(rt).plans()).find((p) => p.key === "pro")!;
    expect(after).toMatchObject({ monthlyMinor: 2000, seasonMinor: 6000, documentsPerPeriod: 8, aiBudgetMicroUsd: 2_000_000 });
    expect(writes.some((w) => w.action === "plans.update")).toBe(true);
    // a second runtime over the same database sees it (it is not in memory)
    setBillingRuntime(createPrismaRuntime(pg.client as never));
    expect((await createBillingReal().listPlans()).find((p) => p.key === "pro")?.prices.find((x) => x.period === "monthly")?.price.amountMinor).toBe(2000);
  });
  it("payments list real orders with the payer's email and filters by status", async () => {
    const rt = getAdminRuntime();
    const all = await billingReads(rt).payments();
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({ userEmail: "payer@example.test", amountMinor: 1500, currency: "USD" });
    expect((await billingReads(rt).payments({ status: "failed" })).map((p) => p.provider)).toEqual(["paystack"]);
    expect((await billingReads(rt).payments({ q: "payer@" })).length).toBe(2);
  });
  it("a refund that exceeds the paid amount, or on an unpaid order, is refused before any provider call", async () => {
    const rt = getAdminRuntime();
    const paid = (await billingReads(rt).payments({ status: "paid" }))[0]!;
    await expect(rt.billing.refund(ctx, { orderId: paid.id, amountMinor: 99999, reason: "too much" })).rejects.toMatchObject({ code: "validation_failed" });
    const failed = (await billingReads(rt).payments({ status: "failed" }))[0]!;
    await expect(rt.billing.refund(ctx, { orderId: failed.id, amountMinor: 100, reason: "not paid" })).rejects.toMatchObject({ code: "conflict" });
    // the provider is not configured in this database, so a valid refund is refused rather than faked
    await expect(rt.billing.refund(ctx, { orderId: paid.id, amountMinor: 500, reason: "customer request" })).rejects.toMatchObject({ code: "conflict" });
  });
  it("payment routing persists in the database and survives a re-configure", async () => {
    const rt = getAdminRuntime();
    await rt.billing.saveRouting(ctx, { reason: "Route Nigeria to Paystack", rules: [{ id: "r1", countries: ["NG"], currencies: ["*"], providers: ["paystack", "stripe"] }] });
    resetAdminRuntime(createAdminRuntime({ users: 3, getSession: async () => null }));
    const db = withSearchPath(pg.client as never, "uniplanr") as never;
    await configureAdmin({ db, apis: { billing: createBillingReal() } });
    expect(getAdminRuntime().billing.routing()[0]).toMatchObject({ countries: ["NG"], providers: ["paystack", "stripe"] });
  });
  it("testing a provider is a real probe: an unconfigured provider fails instead of passing on 'keys look set'", async () => {
    const r = await getAdminRuntime().billing.testConnection(ctx, "stripe");
    expect(r.ok).toBe(false);
  });
});
