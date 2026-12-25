import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { testKeyring } from "@/lib/crypto";
import { createFakeBilling } from "../testing";
import { CouponService } from "../coupons";
import { TermsService, CURRENT_TERMS_VERSION } from "../terms";
import { InMemoryProviderConfigStore, ProviderConfigService, credentialsFromEnv } from "./config";
import { InMemoryOrderStore, InMemoryPaymentEvents, OrderService, PaymentTermsError } from "./orders";
import { createStripe } from "./providers/stripe";
import { createPaystack } from "./providers/paystack";
import { createFlutterwave } from "./providers/flutterwave";
import { createRemita } from "./providers/remita";
import { routeProviders } from "./router";
import * as fx from "./fixtures";
import {
  ProviderError, SignatureError,
  type HttpFn, type HttpRequest, type PaymentOrder, type PaymentProvider, type PaymentProviderKey, type ProviderCredentials, type ProviderTxn,
} from "./types";

const NOW = new Date("2026-12-22T10:00:00Z");
const t = Math.floor(NOW.getTime() / 1000);
const hex = (a: "sha256" | "sha512", k: string, m: string) => createHmac(a, k).update(m).digest("hex");

/** Fake HTTP: routes by "METHOD url-prefix", records requests. */
function fakeHttp(routes: Record<string, (req: HttpRequest) => { status: number; body: unknown }>) {
  const calls: HttpRequest[] = [];
  const http: HttpFn = async (req) => {
    calls.push(req);
    const key = Object.keys(routes).find((k) => `${req.method} ${req.url}`.startsWith(k));
    if (!key) throw new Error(`Unexpected request ${req.method} ${req.url}`);
    const r = routes[key](req);
    return { status: r.status, body: JSON.stringify(r.body) };
  };
  return { http, calls };
}
const creds = (p: Partial<ProviderCredentials> = {}): ProviderCredentials => ({ mode: "test", secretKey: "sk_test_abc", webhookSecret: "whsec_test", ...p });
const order = (o: Partial<PaymentOrder> = {}): PaymentOrder => ({
  id: "ord_1", userId: "u1", plan: "pro", period: "monthly", provider: "stripe", providerRef: "cs_test_a1Synthetic0000", status: "pending",
  amountMinor: 900, currency: "USD", country: "SE", idempotencyKey: "idem-12345678", refundedMinor: 0, flags: [], createdAt: NOW, ...o,
});
const never: HttpFn = async () => { throw new Error("no network"); };

describe("stripe adapter", () => {
  const body = JSON.stringify(fx.stripeCheckoutCompleted("ord_1", 900));
  const sign = (b: string, secret = "whsec_test", ts = t) => `t=${ts},v1=${hex("sha256", secret, `${ts}.${b}`)}`;
  const s = createStripe(creds(), never);
  it("verifies the signature and maps a paid checkout", () => {
    const ev = s.verifyWebhook({ headers: { "stripe-signature": sign(body) }, rawBody: body }, NOW);
    expect(ev).toMatchObject({ type: "payment_succeeded", orderId: "ord_1", amountMinor: 900, currency: "USD", eventId: "evt_1Synthetic0000000000000001" });
  });
  it("rejects tampered body, wrong secret, missing header, stale timestamp", () => {
    const h = sign(body);
    expect(() => s.verifyWebhook({ headers: { "stripe-signature": h }, rawBody: body + " " }, NOW)).toThrow(SignatureError);
    expect(() => s.verifyWebhook({ headers: { "stripe-signature": sign(body, "whsec_other") }, rawBody: body }, NOW)).toThrow(SignatureError);
    expect(() => s.verifyWebhook({ headers: {}, rawBody: body }, NOW)).toThrow(SignatureError);
    expect(() => s.verifyWebhook({ headers: { "stripe-signature": sign(body, "whsec_test", t - 301) }, rawBody: body }, NOW)).toThrow(SignatureError);
  });
  it("accepts any matching v1 during secret rotation", () => {
    const h = `t=${t},v1=deadbeef,v1=${hex("sha256", "whsec_test", `${t}.${body}`)},v0=zzz`;
    expect(s.verifyWebhook({ headers: { "stripe-signature": h }, rawBody: body }, NOW).type).toBe("payment_succeeded");
  });
  it("ignores unpaid completed sessions (delayed methods)", () => {
    const e = fx.stripeCheckoutCompleted("ord_1", 900);
    e.data.object.payment_status = "unpaid";
    const b = JSON.stringify(e);
    expect(s.verifyWebhook({ headers: { "stripe-signature": sign(b) }, rawBody: b }, NOW).type).toBe("ignored");
  });
  it("sends form body, Basic auth and an Idempotency-Key on checkout", async () => {
    const f = fakeHttp({ "POST https://api.stripe.com/v1/checkout/sessions": () => ({ status: 200, body: { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" } }) });
    const r = await createStripe(creds(), f.http).createCheckout({ order: order(), email: "a@example.com", successUrl: "https://x/ok", cancelUrl: "https://x/no", description: "Uniplanr pro" });
    expect(r).toEqual({ providerRef: "cs_test_1", redirectUrl: "https://checkout.stripe.com/c/pay/cs_test_1" });
    const c = f.calls[0];
    expect(c.headers["Idempotency-Key"]).toBe("checkout-idem-12345678");
    expect(c.headers.Authorization).toBe(`Basic ${Buffer.from("sk_test_abc:").toString("base64")}`);
    expect(c.body).toContain("line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=900");
    expect(c.body).toContain("client_reference_id=ord_1");
    expect(c.body).toContain("currency%5D=usd");
  });
  it("maps refund and dispute events", () => {
    const rb = JSON.stringify(fx.stripeChargeRefunded("ord_1", 900, 300));
    expect(s.verifyWebhook({ headers: { "stripe-signature": sign(rb) }, rawBody: rb }, NOW)).toMatchObject({ type: "refund", refundAmountMinor: 300 });
    const db = JSON.stringify(fx.stripeDispute("charge.dispute.closed", "won", "evt_d2"));
    expect(s.verifyWebhook({ headers: { "stripe-signature": sign(db) }, rawBody: db }, NOW)).toMatchObject({ type: "dispute_closed", disputeWon: true });
  });
  it("refund looks up the payment intent, supports partial amounts; reconcile paginates", async () => {
    let n = 0;
    const f = fakeHttp({
      "GET https://api.stripe.com/v1/checkout/sessions/cs_test_a1Synthetic0000": () => ({ status: 200, body: { payment_intent: "pi_1" } }),
      "POST https://api.stripe.com/v1/refunds": () => ({ status: 200, body: { id: "re_1" } }),
      "GET https://api.stripe.com/v1/checkout/sessions?": () => ({ status: 200, body: n++ === 0 ? { has_more: true, data: [{ id: "cs_1", payment_status: "paid", amount_total: 900, currency: "usd", client_reference_id: "o1" }] } : { has_more: false, data: [{ id: "cs_2", status: "expired", amount_total: 900, currency: "usd" }] } }),
    });
    const p = createStripe(creds(), f.http);
    expect(await p.refund(order(), 300, "k1")).toEqual({ outcome: "submitted", providerRefundRef: "re_1" });
    const post = f.calls.find((c) => c.method === "POST")!;
    expect(post.body).toContain("payment_intent=pi_1");
    expect(post.body).toContain("amount=300");
    const txns = await p.reconcile({ from: new Date(0), to: NOW });
    expect(txns.map((x) => x.status)).toEqual(["paid", "failed"]);
    expect(f.calls.at(-1)!.url).toContain("starting_after=cs_1");
  });
});

describe("paystack adapter", () => {
  const body = JSON.stringify(fx.paystackChargeSuccess("ord_1", "ord_1-idem1234", 450000));
  const p = createPaystack(creds({ secretKey: "sk_test_ps" }), never);
  it("verifies the legacy x-paystack-signature (HMAC-SHA512 of body with secret key)", () => {
    const ev = p.verifyWebhook({ headers: { "x-paystack-signature": hex("sha512", "sk_test_ps", body) }, rawBody: body }, NOW);
    expect(ev).toMatchObject({ type: "payment_succeeded", orderId: "ord_1", amountMinor: 450000, currency: "NGN", providerRef: "ord_1-idem1234" });
    expect(() => p.verifyWebhook({ headers: { "x-paystack-signature": "00" }, rawBody: body }, NOW)).toThrow(SignatureError);
  });
  it("verifies the newer timestamped scheme and enforces tolerance (UNVERIFIED format)", () => {
    const sig = (ts: number) => `t=${ts},v1=whk_1:${hex("sha512", "whsec_test", `${ts}.${body}`)}`;
    expect(p.verifyWebhook({ headers: { "paystack-signature": sig(t) }, rawBody: body }, NOW).type).toBe("payment_succeeded");
    expect(() => p.verifyWebhook({ headers: { "paystack-signature": sig(t - 400) }, rawBody: body }, NOW)).toThrow(SignatureError);
  });
  it("initializes in minor units with the order id in metadata; verify maps statuses", async () => {
    const f = fakeHttp({
      "POST https://api.paystack.co/transaction/initialize": () => ({ status: 200, body: { status: true, data: { authorization_url: "https://checkout.paystack.com/abc", reference: "r" } } }),
      "GET https://api.paystack.co/transaction/verify/": () => ({ status: 200, body: { status: true, data: { reference: "r", status: "success", amount: 450000, currency: "NGN", metadata: { order_id: "ord_1" } } } }),
    });
    const pp = createPaystack(creds(), f.http);
    const r = await pp.createCheckout({ order: order({ amountMinor: 450000, currency: "NGN", provider: "paystack" }), email: "a@example.com", successUrl: "https://x/ok", cancelUrl: "", description: "d" });
    expect(r.redirectUrl).toBe("https://checkout.paystack.com/abc");
    expect(JSON.parse(f.calls[0].body!)).toMatchObject({ amount: 450000, currency: "NGN", metadata: { order_id: "ord_1" } });
    expect(await pp.status(order({ providerRef: "r" }))).toMatchObject({ status: "paid", amountMinor: 450000 });
  });
  it("test connection reports failure on bad keys", async () => {
    const f = fakeHttp({ "GET https://api.paystack.co/balance": () => ({ status: 401, body: { status: false } }) });
    expect((await createPaystack(creds(), f.http).testConnection()).ok).toBe(false);
  });
});

describe("flutterwave adapter", () => {
  const f = createFlutterwave(creds({ webhookSecret: "hash123" }), never);
  it("verifies v3 verif-hash and converts major units to minor", () => {
    const body = JSON.stringify(fx.flutterwaveV3Success("ord_1-idem1234", 2500));
    const ev = f.verifyWebhook({ headers: { "verif-hash": "hash123" }, rawBody: body }, NOW);
    expect(ev).toMatchObject({ type: "payment_succeeded", amountMinor: 250000, providerRef: "ord_1-idem1234" });
    expect(() => f.verifyWebhook({ headers: { "verif-hash": "nope" }, rawBody: body }, NOW)).toThrow(SignatureError);
    expect(() => f.verifyWebhook({ headers: {}, rawBody: body }, NOW)).toThrow(SignatureError);
  });
  it("verifies the v4 flutterwave-signature (base64 HMAC-SHA256)", () => {
    const body = JSON.stringify(fx.flutterwaveV4Success("ord_1-idem1234", 2500));
    const sig = createHmac("sha256", "hash123").update(body).digest("base64");
    expect(f.verifyWebhook({ headers: { "flutterwave-signature": sig }, rawBody: body }, NOW)).toMatchObject({ eventId: "wbk_ExAmPlE123", type: "payment_succeeded", amountMinor: 250000 });
  });
  it("creates a v3 hosted link with major-unit amount", async () => {
    const h = fakeHttp({ "POST https://api.flutterwave.com/v3/payments": () => ({ status: 200, body: { status: "success", data: { link: "https://checkout.flutterwave.com/v3/hosted/pay/x" } } }) });
    const r = await createFlutterwave(creds(), h.http).createCheckout({ order: order({ amountMinor: 250000, currency: "NGN", provider: "flutterwave" }), email: "a@example.com", successUrl: "https://x", cancelUrl: "", description: "d" });
    expect(JSON.parse(h.calls[0].body!)).toMatchObject({ amount: 2500, currency: "NGN", tx_ref: "ord_1-idem-123" });
    expect(r.providerRef).toBe("ord_1-idem-123");
  });
  it("unknown reference verifies to null", async () => {
    const h = fakeHttp({ "GET https://api.flutterwave.com/v3/transactions/verify_by_reference": () => ({ status: 200, body: { status: "error" } }) });
    expect(await createFlutterwave(creds(), h.http).status(order({ providerRef: "x" }))).toBeNull();
  });
});

describe("remita adapter (skeleton)", () => {
  it("treats notifications as hints and refunds as manual", async () => {
    const r = createRemita(creds(), never);
    const ev = r.verifyWebhook({ headers: {}, rawBody: JSON.stringify({ reference: "abc", status: "00" }) }, NOW);
    expect(ev.requiresConfirmation).toBe(true);
    expect(await r.refund(order(), null, "k")).toEqual({ outcome: "manual" });
    expect(r.capabilities().currencies).toEqual(["NGN"]);
  });
});

// ───────── order service ─────────
class FakeProvider implements PaymentProvider {
  txns: ProviderTxn[] = [];
  statusFn: (o: PaymentOrder) => ProviderTxn | null = () => null;
  failCheckout: Error | null = null;
  constructor(public key: PaymentProviderKey, private caps = { currencies: ["USD"], countries: [] as string[], methods: ["card" as const] }, private confirm = false) {}
  capabilities() { return this.caps; }
  async createCheckout({ order: o }: { order: PaymentOrder }) {
    if (this.failCheckout) throw this.failCheckout;
    return { providerRef: `${this.key}-${o.id}`, redirectUrl: `https://pay.example/${this.key}/${o.id}` };
  }
  verifyWebhook({ headers, rawBody }: { headers: Record<string, string | undefined>; rawBody: string }) {
    if (headers.sig !== "ok") throw new SignatureError();
    return { provider: this.key, requiresConfirmation: this.confirm, ...JSON.parse(rawBody) };
  }
  async refund() { return { outcome: "submitted" as const, providerRefundRef: "re_1" }; }
  async status(o: PaymentOrder) { return this.statusFn(o); }
  async reconcile() { return this.txns; }
  async testConnection() { return { ok: true }; }
}

async function setup(opts: { providers?: FakeProvider[] } = {}) {
  const fake = createFakeBilling({ now: () => NOW });
  const providers = opts.providers ?? [new FakeProvider("stripe"), new FakeProvider("paystack", { currencies: ["NGN"], countries: ["NG"], methods: ["card"] })];
  const store = new InMemoryProviderConfigStore();
  providers.forEach((p, i) => store.putSettings({ provider: p.key, mode: "test", enabled: true, priority: i, countries: [], currencies: [] }));
  const terms = new TermsService(() => NOW);
  const coupons = new CouponService(() => NOW);
  const orders = new InMemoryOrderStore();
  const svc = new OrderService({
    billing: fake.billing, catalog: fake.deps.catalog, coupons, terms, configStore: store,
    adapters: async () => Object.fromEntries(providers.map((p) => [p.key, p])), orders, events: new InMemoryPaymentEvents(), now: () => NOW,
  });
  await terms.accept("u1", CURRENT_TERMS_VERSION, "checkout");
  const req = { userId: "u1", email: "a@example.com", plan: "pro" as const, period: "monthly" as const, country: "SE", idempotencyKey: "idem-1", successUrl: "https://x/ok", cancelUrl: "https://x/no" };
  const hook = (p: PaymentProviderKey, ev: object) => svc.handleWebhook(p, { headers: { sig: "ok" }, rawBody: JSON.stringify(ev) });
  return { ...fake, providers, svc, orders, coupons, terms, req, hook, store };
}

describe("order service", () => {
  it("requires accepted terms before paying", async () => {
    const s = await setup();
    await expect(s.svc.createCheckout({ ...s.req, userId: "nobody" })).rejects.toThrow(PaymentTermsError);
  });
  it("prices by regional tier and routes by country/currency", async () => {
    const s = await setup();
    const g = await s.svc.createCheckout(s.req);
    expect(g.order).toMatchObject({ currency: "USD", amountMinor: 900, provider: "stripe" });
    const ng = await s.svc.createCheckout({ ...s.req, country: "NG", idempotencyKey: "idem-2" });
    expect(ng.order).toMatchObject({ currency: "NGN", amountMinor: 800_000, provider: "paystack" });
  });
  it("checkout is idempotent per key", async () => {
    const s = await setup();
    const a = await s.svc.createCheckout(s.req);
    const b = await s.svc.createCheckout(s.req);
    expect(b.order.id).toBe(a.order.id);
    expect((await s.orders.list()).length).toBe(1);
  });
  it("a failed checkout gets a new order and a new provider session on the next attempt; the new pending one is then reused", async () => {
    const s = await setup();
    const first = await s.svc.createCheckout(s.req);
    expect(await s.hook("stripe", { eventId: "f1", type: "payment_failed", orderId: first.order.id })).toEqual({ handled: true, action: "applied" });
    const second = await s.svc.createCheckout(s.req); // same key, same day
    expect(second.order.id).not.toBe(first.order.id);
    expect(second.redirectUrl).not.toBe(first.redirectUrl);
    expect(second.order).toMatchObject({ status: "pending", idempotencyKey: "idem-1#2", amountMinor: 900 });
    expect((await s.orders.get(first.order.id))!.status).toBe("failed"); // kept for history and late webhooks
    const third = await s.svc.createCheckout(s.req);
    expect(third.order.id).toBe(second.order.id);
    expect(third.redirectUrl).toBe(second.redirectUrl);
    // and again when the second one fails too
    await s.hook("stripe", { eventId: "f2", type: "payment_failed", orderId: second.order.id });
    expect((await s.svc.createCheckout(s.req)).order.idempotencyKey).toBe("idem-1#3");
    expect((await s.orders.list()).length).toBe(3);
    // paying the new order still works end to end
    const live = (await s.orders.list({ status: "pending" }))[0]!;
    expect(await s.hook("stripe", { eventId: "p1", type: "payment_succeeded", orderId: live.id, amountMinor: 900, currency: "USD" })).toEqual({ handled: true, action: "applied" });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
  });
  it("a session the provider reports as expired is replaced even when its webhook never arrived", async () => {
    const s = await setup();
    const first = await s.svc.createCheckout(s.req);
    s.providers[0].statusFn = (o) => ({ providerRef: o.providerRef!, status: o.id === first.order.id ? "failed" : "pending", amountMinor: 900, currency: "USD" });
    const second = await s.svc.createCheckout(s.req);
    expect(second.order.id).not.toBe(first.order.id);
    expect((await s.orders.get(first.order.id))!.status).toBe("failed");
    expect((await s.svc.createCheckout(s.req)).order.id).toBe(second.order.id);
  });
  it("a pending session is reused while the provider says it is open, has nothing to say, or cannot be reached", async () => {
    const s = await setup();
    const first = await s.svc.createCheckout(s.req);
    for (const statusFn of [
      (o: PaymentOrder) => ({ providerRef: o.providerRef!, status: "pending" as const, amountMinor: 900, currency: "USD" }),
      (o: PaymentOrder) => ({ providerRef: o.providerRef!, status: "abandoned" as const, amountMinor: 900, currency: "USD" }),
      () => null,
      () => { throw new ProviderError("down", 503); },
    ]) {
      s.providers[0].statusFn = statusFn;
      const again = await s.svc.createCheckout(s.req);
      expect(again.order.id).toBe(first.order.id);
      expect(again.redirectUrl).toBe(first.redirectUrl);
    }
    expect((await s.orders.list()).length).toBe(1);
    expect((await s.orders.get(first.order.id))!.status).toBe("pending");
  });
  it("falls back to the next provider when one is down; does not retry rejected requests", async () => {
    const s = await setup({ providers: [new FakeProvider("flutterwave"), new FakeProvider("stripe")] });
    s.providers[0].failCheckout = new ProviderError("down", 503);
    expect((await s.svc.createCheckout(s.req)).order.provider).toBe("stripe");
    s.providers[0].failCheckout = new ProviderError("bad request", 400);
    await expect(s.svc.createCheckout({ ...s.req, idempotencyKey: "idem-3" })).rejects.toThrow("bad request");
  });
  it("applies coupons to the amount and redeems on payment only", async () => {
    const s = await setup();
    await s.coupons.upsert({ code: "HALF", percentOff: 50, expiresAt: null, maxRedemptions: 1, plans: [], active: true });
    const { order } = await s.svc.createCheckout({ ...s.req, couponCode: "half" });
    expect(order.amountMinor).toBe(450);
    expect((await s.coupons.validate("HALF", "u2", "pro", 900)).ok).toBe(true);
    await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 450, currency: "USD" });
    expect(await s.coupons.validate("HALF", "u2", "pro", 900)).toMatchObject({ ok: false, reason: "exhausted" });
  });
  it("paid webhook activates the plan; replay does nothing more", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    const ev = { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" };
    expect(await s.hook("stripe", ev)).toEqual({ handled: true, action: "applied" });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
    expect(await s.hook("stripe", ev)).toEqual({ handled: true, action: "duplicate" });
    // a different event id for an already paid order is also harmless
    expect(await s.hook("stripe", { ...ev, eventId: "e2" })).toEqual({ handled: true, action: "ignored" });
    expect((await s.orders.get(order.id))!.status).toBe("paid");
  });
  it("rejects forged signatures without touching dedupe or orders", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    const r = await s.svc.handleWebhook("stripe", { headers: { sig: "bad" }, rawBody: JSON.stringify({ eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" }) });
    expect(r).toEqual({ handled: false, reason: "bad_signature" });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("free");
    expect(await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" })).toEqual({ handled: true, action: "applied" });
  });
  it("flags amount mismatches instead of granting access", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    expect(await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 1, currency: "USD" })).toEqual({ handled: true, action: "amount_mismatch" });
    expect((await s.orders.get(order.id))!).toMatchObject({ status: "pending", flags: ["amount_mismatch"] });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("free");
  });
  it("late failure events never downgrade a paid order (out-of-order delivery)", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" });
    await s.hook("stripe", { eventId: "e2", type: "payment_failed", orderId: order.id });
    expect((await s.orders.get(order.id))!.status).toBe("paid");
  });
  it("failure on a pending order marks it failed", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await s.hook("stripe", { eventId: "e2", type: "payment_failed", orderId: order.id });
    expect((await s.orders.get(order.id))!.status).toBe("failed");
  });
  it("partial then full refund; full refund revokes access", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" });
    await s.hook("stripe", { eventId: "r1", type: "refund", orderId: order.id, refundAmountMinor: 300 });
    expect((await s.orders.get(order.id))!).toMatchObject({ status: "partially_refunded", refundedMinor: 300 });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
    await s.hook("stripe", { eventId: "r2", type: "refund", orderId: order.id, refundAmountMinor: 900 });
    expect((await s.orders.get(order.id))!.status).toBe("refunded");
    expect((await s.billing.getEntitlements("u1")).plan).toBe("free");
  });
  it("refund API validates amounts and states", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await expect(s.svc.refund(order.id, null)).rejects.toThrow(/pending/);
    await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" });
    await expect(s.svc.refund(order.id, 901)).rejects.toThrow(/Invalid/);
    expect((await s.svc.refund(order.id, 100)).outcome).toBe("submitted");
  });
  it("disputes: opened marks disputed; lost revokes, won restores", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await s.hook("stripe", { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" });
    await s.hook("stripe", { eventId: "d1", type: "dispute_opened", orderId: order.id });
    expect((await s.orders.get(order.id))!.status).toBe("disputed");
    await s.hook("stripe", { eventId: "d2", type: "dispute_closed", orderId: order.id, disputeWon: true });
    expect((await s.orders.get(order.id))!.status).toBe("paid");
    await s.hook("stripe", { eventId: "d3", type: "dispute_closed", orderId: order.id, disputeWon: false });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("free");
  });
  it("hint-only providers (remita) are confirmed through the API before paying", async () => {
    const rem = new FakeProvider("remita", { currencies: ["NGN"], countries: ["NG"], methods: ["card"] }, true);
    const s = await setup({ providers: [rem] });
    const { order } = await s.svc.createCheckout({ ...s.req, country: "NG" });
    const ev = { eventId: "n1", type: "payment_succeeded", providerRef: order.providerRef };
    expect(await s.hook("remita", ev)).toEqual({ handled: true, action: "unconfirmed" });
    rem.statusFn = (o) => ({ providerRef: o.providerRef!, status: "paid", amountMinor: o.amountMinor, currency: o.currency });
    expect(await s.hook("remita", { ...ev, eventId: "n2" })).toEqual({ handled: true, action: "applied" });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
  });
  it("a webhook that fails midway is processed again on the provider's retry", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    const real = s.billing.activateSubscription.bind(s.billing);
    let fail = true;
    s.billing.activateSubscription = async (p) => { if (fail) { fail = false; throw new Error("db blip"); } return real(p); };
    const ev = { eventId: "e1", type: "payment_succeeded", orderId: order.id, amountMinor: 900, currency: "USD" };
    await expect(s.hook("stripe", ev)).rejects.toThrow("db blip");
    expect((await s.orders.get(order.id))!.status).toBe("pending"); // never "paid" without access
    expect(await s.hook("stripe", ev)).toEqual({ handled: true, action: "applied" }); // the retry is not a duplicate
    expect((await s.orders.get(order.id))!.status).toBe("paid");
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
    expect(await s.hook("stripe", ev)).toEqual({ handled: true, action: "duplicate" });
  });
  it("an unconfirmed hint can be retried with the same event id", async () => {
    const rem = new FakeProvider("remita", { currencies: ["NGN"], countries: ["NG"], methods: ["card"] }, true);
    const s = await setup({ providers: [rem] });
    const { order } = await s.svc.createCheckout({ ...s.req, country: "NG" });
    const ev = { eventId: "n1", type: "payment_succeeded", providerRef: order.providerRef };
    expect(await s.hook("remita", ev)).toEqual({ handled: true, action: "unconfirmed" });
    rem.statusFn = (o) => ({ providerRef: o.providerRef!, status: "paid", amountMinor: o.amountMinor, currency: o.currency });
    expect(await s.hook("remita", ev)).toEqual({ handled: true, action: "applied" });
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
  });
  it("reconciliation restores access for an order marked paid without a subscription", async () => {
    const s = await setup();
    const { order } = await s.svc.createCheckout(s.req);
    await s.orders.put({ ...order, status: "paid", paidAt: NOW });
    s.providers[0].txns = [{ providerRef: order.providerRef!, orderId: order.id, status: "paid", amountMinor: order.amountMinor, currency: "USD" }];
    expect((await s.billing.getEntitlements("u1")).plan).toBe("free");
    await s.svc.reconcile(new Date(0), new Date("2027-01-01"));
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
  });
  it("reconciliation heals a missed webhook, flags mismatches and unknown payments", async () => {
    const s = await setup();
    const a = (await s.svc.createCheckout(s.req)).order;
    const b = (await s.svc.createCheckout({ ...s.req, userId: "u1", idempotencyKey: "idem-b", plan: "premium" })).order;
    s.providers[0].txns = [
      { providerRef: a.providerRef!, orderId: a.id, status: "paid", amountMinor: a.amountMinor, currency: "USD" },
      { providerRef: b.providerRef!, orderId: b.id, status: "paid", amountMinor: 1, currency: "USD" },
      { providerRef: "ghost", status: "paid", amountMinor: 5, currency: "USD" },
    ];
    const rep = await s.svc.reconcile(new Date(0), new Date("2027-01-01"));
    expect(rep.healed).toEqual([a.id]);
    expect(rep.mismatches).toEqual([{ orderId: b.id, reason: "amount_or_currency" }]);
    expect(rep.missingOrders).toEqual(["stripe:ghost"]);
    expect((await s.billing.getEntitlements("u1")).plan).toBe("pro");
  });
});

describe("routing", () => {
  it("honours enabled, priority, currency, country and the student's preference", async () => {
    const s = await setup({ providers: [new FakeProvider("paystack", { currencies: ["NGN"], countries: ["NG"], methods: ["card"] }), new FakeProvider("flutterwave", { currencies: ["NGN"], countries: ["NG"], methods: ["card"] }), new FakeProvider("stripe")] });
    const ad = Object.fromEntries(s.providers.map((p) => [p.key, p]));
    expect(await routeProviders(s.store, ad, { country: "NG", currency: "NGN" })).toEqual(["paystack", "flutterwave"]);
    expect(await routeProviders(s.store, ad, { country: "NG", currency: "NGN", preferred: "flutterwave" })).toEqual(["flutterwave", "paystack"]);
    expect(await routeProviders(s.store, ad, { country: "SE", currency: "USD" })).toEqual(["stripe"]);
    await s.store.putSettings({ provider: "paystack", mode: "test", enabled: false, priority: 0, countries: [], currencies: [] });
    expect(await routeProviders(s.store, ad, { country: "NG", currency: "NGN" })).toEqual(["flutterwave"]);
    await s.store.putSettings({ provider: "stripe", mode: "test", enabled: true, priority: 9, countries: ["SE"], currencies: ["USD"] });
    expect(await routeProviders(s.store, ad, { country: "DE", currency: "USD" })).toEqual([]);
  });
});

describe("provider config (encrypted, write-only)", () => {
  const mk = (env: Record<string, string> = {}) => {
    const audit: unknown[] = [];
    const keyring = testKeyring(["k1"]);
    const store = new InMemoryProviderConfigStore();
    return { audit, keyring, store, svc: new ProviderConfigService({ store, keyring, audit: (e) => void audit.push(e), env, now: () => NOW }) };
  };
  it("stores ciphertext only, returns credentials server-side, exposes only a masked hint", async () => {
    const c = mk();
    await c.svc.setCredentials("admin1", "stripe", "test", { secretKey: "sk_test_SECRET9999", webhookSecret: "whsec_x" });
    const row = (await c.store.getCredentials("stripe", "test"))!;
    expect(row.ciphertext).not.toContain("SECRET9999");
    expect(await c.svc.getProviderConfig("stripe", "test")).toMatchObject({ secretKey: "sk_test_SECRET9999", webhookSecret: "whsec_x" });
    await c.store.putSettings({ provider: "stripe", mode: "test", enabled: true, priority: 0, countries: [], currencies: [] });
    const pub = JSON.stringify(await c.svc.publicStatus());
    expect(pub).not.toContain("SECRET");
    expect(pub).toContain("…9999");
    expect(JSON.stringify(c.audit)).not.toContain("SECRET");
  });
  it("rotation audits, and master-key rotation re-wraps without losing access", async () => {
    const c = mk();
    await c.svc.setCredentials("a", "paystack", "live", { secretKey: "sk_live_1" });
    await c.svc.setCredentials("a", "paystack", "live", { secretKey: "sk_live_2" });
    expect((c.audit as { action: string }[]).map((e) => e.action)).toEqual(["credentials_set", "credentials_rotated"]);
    const ring2 = { currentKeyId: "k2", keys: { ...c.keyring.keys, k2: testKeyring(["k2"]).keys.k2 } };
    const svc2 = new ProviderConfigService({ store: c.store, keyring: ring2, audit: () => {}, env: {} });
    expect(await svc2.rotateMasterKey()).toBe(1);
    const only2 = new ProviderConfigService({ store: c.store, keyring: { currentKeyId: "k2", keys: { k2: ring2.keys.k2 } }, audit: () => {}, env: {} });
    expect((await only2.getProviderConfig("paystack", "live"))!.secretKey).toBe("sk_live_2");
  });
  it("a credential blob cannot be swapped between providers", async () => {
    const c = mk();
    await c.svc.setCredentials("a", "stripe", "test", { secretKey: "sk_test_1" });
    const row = (await c.store.getCredentials("stripe", "test"))!;
    await c.store.putCredentials({ ...row, provider: "paystack" });
    await expect(c.svc.getProviderConfig("paystack", "test")).rejects.toThrow();
  });
  it("env vars take precedence over stored credentials", async () => {
    const c = mk({ STRIPE_SECRET_KEY: "sk_live_ENV", STRIPE_WEBHOOK_SECRET: "whsec_env" });
    await c.svc.setCredentials("a", "stripe", "test", { secretKey: "sk_test_store" });
    expect(await c.svc.getProviderConfig("stripe")).toMatchObject({ secretKey: "sk_live_ENV", mode: "live" });
    expect(credentialsFromEnv("paystack", {})).toBeNull();
  });
});
