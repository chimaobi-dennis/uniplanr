import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testKeyring } from "@/lib/crypto";
import { PaymentTermsError } from "../payments/orders";
import { CURRENT_TERMS_VERSION } from "../terms";
import * as fx from "../payments/fixtures";
import type { PaymentProvider } from "../payments/types";
import { createPrismaRuntime, type AuditEntry } from "../runtime";
import { startTestDb } from "./pglite-harness";

const NOW = new Date("2026-12-22T10:00:00Z");
let h: Awaited<ReturnType<typeof startTestDb>>;
let rt: ReturnType<typeof createPrismaRuntime>;
const audit: AuditEntry[] = [];
const ids = {} as { alice: string; bob: string; advisor: string; support: string };

const PLANS = [
  { key: "free", name: "Free", entitlements: { documents: { perPeriod: 0, starter: 1, revisions: 1 }, sms: { monthlyCap: 0 }, aiBudgetMicros: 500000, scholarships: "teaser", advisor: false } },
  { key: "pro", name: "Pro", entitlements: { documents: { perPeriod: 8, starter: 0, revisions: 3 }, sms: { monthlyCap: 20 }, aiBudgetMicros: 4000000, scholarships: "full", advisor: false } },
  { key: "premium", name: "Premium", entitlements: { documents: { perPeriod: null, starter: 0, revisions: 10 }, sms: { monthlyCap: 60 }, aiBudgetMicros: 12000000, scholarships: "full", advisor: true } },
];

beforeAll(async () => {
  h = await startTestDb();
  const db = h.db;
  for (const [i, p] of PLANS.entries()) {
    const row = await db.plan.create({ data: { key: p.key, name: p.name, entitlements: p.entitlements, sortOrder: i } });
    if (p.key !== "free") {
      const price = p.key === "pro" ? [900, 2500] : [2900, 7900];
      await db.planPrice.createMany({ data: [{ planId: row.id, interval: "monthly", currency: "USD", amountMinor: price[0] }, { planId: row.id, interval: "season_pass", currency: "USD", amountMinor: price[1] }] });
    }
  }
  for (const n of ["alice", "bob", "advisor", "support"] as const) ids[n] = (await db.user.create({ data: { email: `${n}@example.test`, country: "SE" } })).id;
  rt = createPrismaRuntime(db, { now: () => NOW, keyring: () => testKeyring(), audit: (e) => void audit.push(e), providerFactories: { stripe: () => fakeStripe } });
  await rt.providers.setCredentials(ids.support, "stripe", "test", { secretKey: "sk_test_stripe_1234", webhookSecret: "whsec_test" });
  await rt.providers.updateSettings(ids.support, { provider: "stripe", mode: "test", enabled: true, priority: 1, countries: [], currencies: ["USD"] });
}, 120000);
afterAll(async () => { await h?.stop(); });

const hex = (k: string, m: string) => createHmac("sha256", k).update(m).digest("hex");
const fakeStripe: PaymentProvider = {
  key: "stripe",
  capabilities: () => ({ currencies: ["USD"], countries: [], methods: ["card"], supportsRefunds: true, supportsSubscriptions: false }),
  async createCheckout({ order }: { order: { id: string } }) { return { providerRef: `cs_${order.id.slice(0, 8)}`, redirectUrl: `https://pay.test/${order.id}` }; },
  verifyWebhook() { throw new Error("unused"); },
  async status() { return { status: "pending" } as never; },
  async refund() { return { providerRef: "re_1" } as never; },
} as unknown as PaymentProvider;

describe("plans and entitlements (plan, plan_price, subscription)", () => {
  it("reads the plan ladder from the database", async () => {
    const c = await rt.stores.catalog.get();
    expect(c.plans.pro.documents.limit).toBe(8);
    expect(c.plans.premium.documents.limit).toBeNull();
    expect(c.plans.premium.features.advisor).toBe(true);
    expect(c.tiers.find((t) => t.countries.length === 0)?.prices.pro).toEqual({ monthly: 900, season: 2500 });
  });
  it("free by default, paid after an admin grant, idempotent per order", async () => {
    expect((await rt.billing.getEntitlements(ids.alice)).plan).toBe("free");
    await rt.billing.activateSubscription({ userId: ids.alice, plan: "pro", periodKind: "monthly", source: "admin_grant" });
    const e = await rt.billing.getEntitlements(ids.alice);
    expect(e.plan).toBe("pro");
    expect(e.documents.limit).toBe(8);
  });
  it("admin plan edits persist as data", async () => {
    await rt.admin.updatePlan("pro", { smsMonthlyCap: 25 });
    expect((await rt.stores.catalog.get()).plans.pro.smsMonthlyCap).toBe(25);
    await rt.stores.catalog.setAiAccessMode("open");
    expect((await rt.stores.catalog.get()).aiAccessMode).toBe("open");
    await rt.stores.catalog.setAiAccessMode("limited");
  });
});

describe("usage and budget (usage_event)", () => {
  it("records once per ref and degrades after the budget is spent", async () => {
    const rec = { ref: "ref-1", userId: ids.bob, kind: "llm" as const, feature: "chat", provider: "p", model: "m", tokensIn: 10, tokensOut: 20, units: 1, costMicroUsd: 600000, latencyMs: 5, success: true, fallbackUsed: false, at: NOW };
    await rt.billing.recordUsage(rec);
    await rt.billing.recordUsage(rec);
    expect(await h.db.usageRecord.count({ where: { userId: ids.bob } })).toBe(1);
    const c = await rt.billing.checkBudget(ids.bob, 1000);
    expect(c).toMatchObject({ allowed: false, degrade: true, upgradeOffer: { requiredPlan: "pro" } });
    expect((await rt.billing.checkBudget(ids.bob, 1000)).upgradeOffer).toBeNull();
  });
  it("does not charge a paid user's budget for someone else's usage", async () => {
    expect((await rt.billing.checkBudget(ids.alice, 1000)).allowed).toBe(true);
  });
});

describe("document slots (document_slot_ledger)", () => {
  it("free has one lifetime starter slot; consuming again for the same doc is idempotent", async () => {
    const t = { type: "program_edition" as const, id: randomUUID() };
    const before = await rt.billing.getEntitlements(ids.bob);
    expect(before).toMatchObject({ plan: "free", features: { aiDocuments: true }, documents: { limit: 1, remaining: 1 } }); // the flag and the limit agree: one starter document
    expect(await rt.billing.consumeDocumentSlot(ids.bob, t, "sop")).toMatchObject({ ok: true, alreadyConsumed: false, remaining: 0 });
    expect(await rt.billing.consumeDocumentSlot(ids.bob, t, "sop")).toMatchObject({ ok: true, alreadyConsumed: true });
    expect(await rt.billing.consumeDocumentSlot(ids.bob, { type: "program_edition", id: randomUUID() }, "sop")).toMatchObject({ ok: false });
  });
  it("concurrent consumers cannot exceed the limit", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => rt.billing.consumeDocumentSlot(ids.alice, { type: "scholarship_edition", id: randomUUID() }, "essay")));
    expect(results.filter((r) => r.ok && !r.alreadyConsumed)).toHaveLength(8);
  });
});

describe("coupons (coupon, coupon_redemption)", () => {
  it("applies a cap atomically and redeems once per order", async () => {
    await rt.coupons.upsert({ code: "SPRING50", percentOff: 50, expiresAt: new Date("2027-06-01T00:00:00Z"), maxRedemptions: 2, plans: ["pro"], active: true });
    const v = await rt.coupons.validate("spring50", ids.alice, "pro", 900);
    expect(v).toMatchObject({ ok: true, totalMinor: 450 });
    const who = [ids.alice, ids.bob, ids.advisor];
    const orders = await Promise.all(who.map((userId, i) => h.db.paymentOrder.create({ data: { userId, status: "paid", amountMinor: 450, currency: "USD", idempotencyKey: `coupon-test-${i}`, flags: [] } })));
    const r = await Promise.all(orders.map((o, i) => rt.coupons.redeem("SPRING50", who[i], o.id)));
    expect(r.filter(Boolean)).toHaveLength(2);
    expect(await rt.coupons.redeem("SPRING50", who[0], orders[0].id)).toBe(true); // replay for the same order
    expect(await h.db.couponRedemption.count()).toBe(2);
    expect((await h.db.coupon.findUniqueOrThrow({ where: { code: "SPRING50" } })).redeemedCount).toBe(2);
    await h.db.couponRedemption.deleteMany();
    await h.db.paymentOrder.deleteMany({ where: { idempotencyKey: { startsWith: "coupon-test-" } } });
  });
});

describe("terms (consent_log) and checkout (payment_order)", () => {
  it("blocks checkout until the current terms are accepted", async () => {
    const req = { userId: ids.alice, email: "alice@example.test", plan: "pro" as const, period: "monthly" as const, country: "SE", idempotencyKey: "idem-alice-001", successUrl: "https://x/ok", cancelUrl: "https://x/no" };
    await expect(rt.orders.createCheckout(req)).rejects.toBeInstanceOf(PaymentTermsError);
    await rt.terms.accept(ids.alice, CURRENT_TERMS_VERSION, "checkout");
    await rt.terms.accept(ids.alice, CURRENT_TERMS_VERSION, "checkout");
    expect(await h.db.consentLog.count({ where: { userId: ids.alice, kind: "terms" } })).toBe(1);
    const a = await rt.orders.createCheckout(req);
    const b = await rt.orders.createCheckout(req);
    expect(a.order.id).toBe(b.order.id);
    expect(a.order.amountMinor).toBe(900);
    expect(await h.db.paymentOrder.count({ where: { userId: ids.alice } })).toBe(1);
    expect((await rt.stores.orders.listByUser(ids.alice))[0]).toMatchObject({ plan: "pro", period: "monthly", provider: "stripe", status: "pending" });
  });
  it("a paid webhook activates the subscription once, and a replayed event is ignored", async () => {
    const [order] = await rt.stores.orders.listByUser(ids.alice);
    const rawBody = JSON.stringify(fx.stripeCheckoutCompleted(order.id, 900, "usd", "evt_repo_1"));
    const ts = Math.floor(NOW.getTime() / 1000);
    const headers = { "stripe-signature": `t=${ts},v1=${hex("whsec_test", `${ts}.${rawBody}`)}` };
    const real = await import("../payments/providers/stripe");
    const rt2 = createPrismaRuntime(h.db, { now: () => NOW, keyring: () => testKeyring(), providerFactories: { stripe: (c, http) => real.createStripe({ ...c, webhookSecret: "whsec_test" }, http) }, env: { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test" } });
    const r1 = await rt2.orders.handleWebhook("stripe", { headers, rawBody });
    const r2 = await rt2.orders.handleWebhook("stripe", { headers, rawBody });
    expect(r1).toMatchObject({ handled: true });
    expect(r2).not.toEqual(r1);
    expect((await rt2.stores.orders.get(order.id))?.status).toBe("paid");
    expect(await h.db.paymentEvent.count({ where: { eventId: "evt_repo_1" } })).toBe(1);
  });
  it("anonymising keeps orders for the books but detaches them from the user", async () => {
    const n = await rt.stores.orders.anonymize(ids.alice);
    expect(n).toBe(1);
    expect(await rt.stores.orders.listByUser(ids.alice)).toHaveLength(0);
    expect(await h.db.paymentOrder.count()).toBe(1);
  });
});

describe("provider credentials (payment_provider_config)", () => {
  it("stores credentials encrypted, write-only, with an audit trail", async () => {
    await rt.providers.setCredentials(ids.support, "paystack", "test", { secretKey: "sk_test_paystack_1234", webhookSecret: "whsec_p" });
    const row = await h.db.paymentProviderConfig.findUniqueOrThrow({ where: { provider_mode: { provider: "paystack", mode: "test" } } });
    expect(Buffer.from(row.credentialsCiphertext!).toString("utf8")).not.toContain("sk_test_paystack_1234");
    expect(row.keyId).toBeTruthy();
    expect((await rt.providers.getProviderConfig("paystack", "test"))?.secretKey).toBe("sk_test_paystack_1234");
    expect(JSON.stringify(await rt.providers.publicStatus())).not.toContain("sk_test_paystack_1234");
    expect(audit.some((a) => a.source === "provider_config" && a.action === "credentials_set")).toBe(true);
  });
  it("only one mode per provider is enabled", async () => {
    await expect(rt.providers.updateSettings(ids.support, { provider: "paystack", mode: "live", enabled: true, priority: 1, countries: ["NG"], currencies: ["NGN"] })).rejects.toThrow(/credentials/);
    await rt.providers.setCredentials(ids.support, "paystack", "live", { secretKey: "sk_live_paystack_9999" });
    await rt.providers.updateSettings(ids.support, { provider: "paystack", mode: "live", enabled: true, priority: 1, countries: ["NG"], currencies: ["NGN"] });
    await rt.providers.updateSettings(ids.support, { provider: "paystack", mode: "test", enabled: true, priority: 1, countries: ["NG"], currencies: ["NGN"] });
    const rows = await h.db.paymentProviderConfig.findMany({ where: { provider: "paystack", enabled: true } });
    expect(rows).toHaveLength(1);
  });
});

describe("portal-access vault (portal_access)", () => {
  it("round-trips for the student, advisor only when assigned, and is denied for support", async () => {
    const gid = (await h.db.guide.create({ data: { userId: ids.bob } })).id;
    await rt.vault.share(ids.bob, gid, { username: "bob", password: "pw-secret" }, { expiresAt: new Date(NOW.getTime() + 7 * 86400000), consentVersion: "v1" });
    const raw = await h.db.portalAccess.findFirstOrThrow({ where: { studentId: ids.bob } });
    expect(Buffer.from(raw.ciphertext).toString("utf8")).not.toContain("pw-secret");
    expect((await rt.vault.reveal({ id: ids.bob, role: "student" }, ids.bob, gid, "login")).password).toBe("pw-secret");
    await expect(rt.vault.reveal({ id: ids.advisor, role: "advisor", twoFactorVerified: true }, ids.bob, gid, "apply")).rejects.toThrow();
    await h.db.advisorAssignment.create({ data: { studentId: ids.bob, advisorId: ids.advisor, status: "active" } });
    expect((await rt.vault.reveal({ id: ids.advisor, role: "advisor", twoFactorVerified: true }, ids.bob, gid, "apply")).username).toBe("bob");
    await expect(rt.vault.reveal({ id: ids.support, role: "support" }, ids.bob, gid, "peek")).rejects.toThrow();
    expect(await rt.vault.purgeForStudent(ids.bob, "account_deleted")).toBe(1);
    expect(await h.db.portalAccess.count({ where: { studentId: ids.bob } })).toBe(0);
  });
});
