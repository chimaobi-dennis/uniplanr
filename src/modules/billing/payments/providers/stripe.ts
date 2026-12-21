/* eslint-disable @typescript-eslint/no-explicit-any -- provider JSON is untyped; only whitelisted fields are read after signature verification */
import {
  ProviderError, SignatureError,
  type CheckoutInput, type HttpFn, type NormalizedEvent, type PaymentOrder, type PaymentProvider, type ProviderCredentials, type ProviderTxn,
} from "../types";
import { callJson, form, hmacHex, lower, safeEqual } from "../util";

/**
 * Stripe adapter. Verified against docs.stripe.com (Checkout Sessions API,
 * Webhooks, Refunds, Balance): form-encoded bodies, Basic auth with the secret
 * key, `Idempotency-Key` on POST, `Stripe-Signature: t=..,v1=..` signed as
 * HMAC-SHA256(whsec, `${t}.${rawBody}`), 5 minute tolerance.
 */
const BASE = "https://api.stripe.com/v1";
const TOLERANCE_S = 300;

export function createStripe(creds: ProviderCredentials, http: HttpFn): PaymentProvider {
  const auth = { Authorization: `Basic ${Buffer.from(`${creds.secretKey}:`).toString("base64")}` };
  const formHeaders = (idem?: string) => ({
    ...auth,
    "Content-Type": "application/x-www-form-urlencoded",
    ...(idem ? { "Idempotency-Key": idem } : {}),
  });

  const metaRef = (o: { client_reference_id?: string | null; metadata?: Record<string, string> | null }) =>
    o.client_reference_id ?? o.metadata?.order_id ?? undefined;

  return {
    key: "stripe",
    capabilities: () => ({ currencies: ["USD", "EUR", "GBP", "SEK", "ZAR", "KES", "GHS"], countries: [], methods: ["card"] }),

    async createCheckout({ order, email, successUrl, cancelUrl, description }: CheckoutInput) {
      const body = form({
        mode: "payment",
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: order.id,
        customer_email: email,
        "line_items[0][quantity]": 1,
        "line_items[0][price_data][currency]": lower(order.currency),
        "line_items[0][price_data][unit_amount]": order.amountMinor,
        "line_items[0][price_data][product_data][name]": description,
        "metadata[order_id]": order.id,
        "payment_intent_data[metadata][order_id]": order.id,
      });
      const r = await callJson<{ id: string; url: string }>(http, {
        method: "POST", url: `${BASE}/checkout/sessions`, headers: formHeaders(`checkout-${order.idempotencyKey}`), body,
      });
      return { providerRef: r.id, redirectUrl: r.url };
    },

    verifyWebhook({ headers, rawBody }, now) {
      const header = headers["stripe-signature"];
      if (!header || !creds.webhookSecret) throw new SignatureError();
      let t = "";
      const sigs: string[] = [];
      for (const part of header.split(",")) {
        const i = part.indexOf("=");
        const k = part.slice(0, i).trim();
        const v = part.slice(i + 1).trim();
        if (k === "t") t = v;
        else if (k === "v1") sigs.push(v);
      }
      if (!t || !sigs.length) throw new SignatureError();
      const expected = hmacHex("sha256", creds.webhookSecret, `${t}.${rawBody}`);
      if (!sigs.some((s) => safeEqual(s, expected))) throw new SignatureError();
      if (Math.abs(now.getTime() / 1000 - Number(t)) > TOLERANCE_S) throw new SignatureError("Webhook timestamp outside tolerance");

      const ev = JSON.parse(rawBody) as { id: string; type: string; data: { object: Record<string, any> } };
      const o = ev.data.object;
      const base = { provider: "stripe" as const, eventId: ev.id };
      switch (ev.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
          // Fulfil only when actually paid (delayed methods complete unpaid first).
          if (o.payment_status !== "paid") return { ...base, type: "ignored" };
          return { ...base, type: "payment_succeeded", orderId: metaRef(o), providerRef: o.id, amountMinor: o.amount_total, currency: String(o.currency).toUpperCase() };
        case "checkout.session.async_payment_failed":
        case "checkout.session.expired":
          return { ...base, type: "payment_failed", orderId: metaRef(o), providerRef: o.id };
        case "charge.refunded":
          return { ...base, type: "refund", orderId: metaRef(o), providerRef: o.payment_intent, refundAmountMinor: o.amount_refunded, amountMinor: o.amount, currency: String(o.currency).toUpperCase() };
        case "charge.dispute.created":
          return { ...base, type: "dispute_opened", orderId: metaRef(o), providerRef: o.payment_intent, amountMinor: o.amount };
        case "charge.dispute.closed":
          return { ...base, type: "dispute_closed", orderId: metaRef(o), providerRef: o.payment_intent, disputeWon: o.status === "won" };
        default:
          return { ...base, type: "ignored" };
      }
    },

    async refund(order: PaymentOrder, amountMinor, idem) {
      // Refunds need the PaymentIntent; look it up from the checkout session.
      const s = await callJson<{ payment_intent: string | null }>(http, { method: "GET", url: `${BASE}/checkout/sessions/${order.providerRef}`, headers: auth });
      if (!s.payment_intent) throw new ProviderError("Session has no payment intent yet");
      const r = await callJson<{ id: string }>(http, {
        method: "POST", url: `${BASE}/refunds`, headers: formHeaders(`refund-${idem}`),
        body: form({ payment_intent: s.payment_intent, amount: amountMinor ?? undefined, "metadata[order_id]": order.id }),
      });
      return { outcome: "submitted" as const, providerRefundRef: r.id };
    },

    async status(order): Promise<ProviderTxn | null> {
      if (!order.providerRef) return null;
      const s = await callJson<any>(http, { method: "GET", url: `${BASE}/checkout/sessions/${order.providerRef}`, headers: auth });
      return toTxn(s);
    },

    async reconcile({ from, to }) {
      const out: ProviderTxn[] = [];
      let after: string | undefined;
      for (;;) {
        const qs = form({
          limit: 100,
          "created[gte]": Math.floor(from.getTime() / 1000),
          "created[lt]": Math.floor(to.getTime() / 1000),
          starting_after: after,
        });
        const page = await callJson<{ data: any[]; has_more: boolean }>(http, { method: "GET", url: `${BASE}/checkout/sessions?${qs}`, headers: auth });
        out.push(...page.data.map(toTxn));
        if (!page.has_more || !page.data.length) break;
        after = page.data[page.data.length - 1].id;
      }
      return out;
    },

    async testConnection() {
      try {
        const b = await callJson<{ livemode: boolean }>(http, { method: "GET", url: `${BASE}/balance`, headers: auth });
        return { ok: true, mode: b.livemode ? "live" : "test" };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : "error" };
      }
    },
  };
}

function toTxn(s: any): ProviderTxn {
  const status = s.payment_status === "paid" ? "paid" : s.status === "expired" ? "failed" : "pending";
  return { providerRef: s.id, orderId: s.client_reference_id ?? s.metadata?.order_id ?? undefined, status, amountMinor: s.amount_total ?? 0, currency: String(s.currency ?? "").toUpperCase() };
}

export type { NormalizedEvent };
