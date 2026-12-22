/* eslint-disable @typescript-eslint/no-explicit-any -- provider JSON is untyped; only whitelisted fields are read after signature verification */
import {
  ProviderError, SignatureError,
  type CheckoutInput, type HttpFn, type PaymentProvider, type ProviderCredentials, type ProviderTxn,
} from "../types";
import { callJson, hmacHex, safeEqual } from "../util";

/**
 * Paystack adapter. Request/response shapes follow Paystack's official OpenAPI
 * (github.com/PaystackOSS/openapi). Amounts are minor units (kobo/pesewas).
 * Webhook verification supports BOTH documented schemes because the docs
 * pages were not reachable at implementation time (see status file):
 *  - legacy: `x-paystack-signature` = HMAC-SHA512(secret key, rawBody)
 *  - newer:  `Paystack-Signature` = `t=<unix>,v1=<keyId>:<hex>` (HMAC-SHA512(signing secret, `${t}.${rawBody}`)), 300 s tolerance.
 * Fixtures for the newer scheme are UNVERIFIED against live docs: re-check before go-live.
 */
const BASE = "https://api.paystack.co";
const TOLERANCE_S = 300;

export function createPaystack(creds: ProviderCredentials, http: HttpFn): PaymentProvider {
  const headers = { Authorization: `Bearer ${creds.secretKey}`, "Content-Type": "application/json" };

  return {
    key: "paystack",
    capabilities: () => ({
      currencies: ["NGN", "GHS", "ZAR", "KES", "USD"],
      countries: ["NG", "GH", "ZA", "KE"],
      methods: ["card", "bank_transfer", "ussd", "mobile_money"],
    }),

    async createCheckout({ order, email, successUrl }: CheckoutInput) {
      // Reference is unique per attempt; the order id is echoed in metadata.
      const reference = `${order.id}-${order.idempotencyKey.slice(0, 8)}`;
      const r = await callJson<{ status: boolean; data: { authorization_url: string; reference: string } }>(http, {
        method: "POST", url: `${BASE}/transaction/initialize`, headers,
        body: JSON.stringify({ email, amount: order.amountMinor, currency: order.currency, reference, callback_url: successUrl, metadata: { order_id: order.id } }),
      });
      if (!r.status) throw new ProviderError("Paystack initialize failed");
      return { providerRef: r.data.reference, redirectUrl: r.data.authorization_url };
    },

    verifyWebhook({ headers: h, rawBody }, now) {
      const next = h["paystack-signature"];
      const legacy = h["x-paystack-signature"];
      if (next && creds.webhookSecret) {
        let t = "";
        const sigs: string[] = [];
        for (const part of next.split(",")) {
          const i = part.indexOf("=");
          const k = part.slice(0, i).trim();
          const v = part.slice(i + 1).trim();
          if (k === "t") t = v;
          else if (k === "v1") sigs.push(v.includes(":") ? v.slice(v.lastIndexOf(":") + 1) : v);
        }
        const expected = hmacHex("sha512", creds.webhookSecret, `${t}.${rawBody}`);
        if (!t || !sigs.some((s) => safeEqual(s, expected))) throw new SignatureError();
        if (Math.abs(now.getTime() / 1000 - Number(t)) > TOLERANCE_S) throw new SignatureError("Webhook timestamp outside tolerance");
      } else if (legacy) {
        if (!safeEqual(legacy, hmacHex("sha512", creds.secretKey, rawBody))) throw new SignatureError();
      } else throw new SignatureError();

      const ev = JSON.parse(rawBody) as { event: string; data: Record<string, any> };
      const d = ev.data;
      // No documented event id: dedupe on event + object id (+ status for refunds).
      const eventId = `${ev.event}:${d.id ?? d.reference ?? d.transaction_reference}:${d.status ?? ""}`;
      const base = { provider: "paystack" as const, eventId };
      switch (ev.event) {
        case "charge.success":
          return { ...base, type: "payment_succeeded", orderId: d.metadata?.order_id, providerRef: d.reference, amountMinor: d.amount, currency: d.currency };
        case "refund.processed":
        case "refund.pending":
        case "refund.processing":
          return { ...base, type: ev.event === "refund.processed" ? "refund" : "ignored", orderId: d.metadata?.order_id, providerRef: d.transaction_reference ?? d.transaction?.reference, refundAmountMinor: d.amount, currency: d.currency };
        case "charge.dispute.create":
          return { ...base, type: "dispute_opened", providerRef: d.transaction?.reference };
        case "charge.dispute.resolve":
          return { ...base, type: "dispute_closed", providerRef: d.transaction?.reference, disputeWon: d.resolution === "merchant-accepted" ? false : true };
        default:
          return { ...base, type: "ignored" };
      }
    },

    async refund(order, amountMinor) {
      const r = await callJson<{ status: boolean; data: { id: number } }>(http, {
        method: "POST", url: `${BASE}/refund`, headers,
        body: JSON.stringify({ transaction: order.providerRef, ...(amountMinor !== null ? { amount: amountMinor } : {}) }),
      });
      if (!r.status) throw new ProviderError("Paystack refund failed");
      return { outcome: "submitted" as const, providerRefundRef: String(r.data.id) };
    },

    async status(order): Promise<ProviderTxn | null> {
      if (!order.providerRef) return null;
      const r = await http({ method: "GET", url: `${BASE}/transaction/verify/${encodeURIComponent(order.providerRef)}`, headers });
      if (r.status === 404) return null;
      if (r.status >= 400) throw new ProviderError(`Paystack ${r.status}`, r.status);
      return toTxn(JSON.parse(r.body).data);
    },

    async reconcile({ from, to }) {
      const out: ProviderTxn[] = [];
      for (let page = 1; ; page++) {
        const qs = `perPage=100&page=${page}&from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
        const r = await callJson<{ data: any[]; meta: { pageCount: number } }>(http, { method: "GET", url: `${BASE}/transaction?${qs}`, headers });
        out.push(...r.data.map(toTxn));
        if (page >= (r.meta?.pageCount ?? 1)) break;
      }
      return out;
    },

    async testConnection() {
      try {
        await callJson(http, { method: "GET", url: `${BASE}/balance`, headers });
        return { ok: true, mode: creds.secretKey.startsWith("sk_live") ? "live" : "test" };
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : "error" };
      }
    },
  };
}

function toTxn(d: any): ProviderTxn {
  const map: Record<string, ProviderTxn["status"]> = { success: "paid", failed: "failed", abandoned: "abandoned", reversed: "refunded" };
  return { providerRef: d.reference, orderId: d.metadata?.order_id, status: map[d.status] ?? "pending", amountMinor: d.amount, currency: d.currency };
}
