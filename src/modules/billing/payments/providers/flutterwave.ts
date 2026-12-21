/* eslint-disable @typescript-eslint/no-explicit-any -- provider JSON is untyped; only whitelisted fields are read after signature verification */
import { createHmac } from "node:crypto";
import {
  ProviderError, SignatureError,
  type CheckoutInput, type HttpFn, type PaymentProvider, type ProviderCredentials, type ProviderTxn,
} from "../types";
import { callJson, majorToMinor, minorToMajor, safeEqual } from "../util";

/**
 * Flutterwave adapter on the v3 API, because v3 `POST /v3/payments` is the only
 * documented hosted-link flow (v4 has no hosted link in the docs read; it is
 * order/charge based). Docs: developer.flutterwave.com/docs/*.
 * - Amounts are decimal MAJOR units in v3 (converted at this boundary).
 * - `tx_ref` = our order id (+ attempt suffix); the provider transaction id is
 *   not returned at creation, so providerRef is the tx_ref.
 * - Webhook: v3 `verif-hash` header equals the dashboard secret hash (plain,
 *   constant-time compare). The v4 `flutterwave-signature` (base64 HMAC-SHA256
 *   of the raw body with the secret hash) is also accepted so a later v4 move needs no change.
 * - No timestamp exists, so replay safety rests on dedupe + always re-verifying through the API.
 */
const BASE = "https://api.flutterwave.com/v3";

export function createFlutterwave(creds: ProviderCredentials, http: HttpFn): PaymentProvider {
  const headers = { Authorization: `Bearer ${creds.secretKey}`, "Content-Type": "application/json" };

  return {
    key: "flutterwave",
    capabilities: () => ({
      currencies: ["NGN", "GHS", "KES", "ZAR", "USD", "UGX", "TZS"],
      countries: ["NG", "GH", "KE", "ZA", "UG", "TZ"],
      methods: ["card", "bank_transfer", "ussd", "mobile_money"],
    }),

    async createCheckout({ order, email, successUrl, description }: CheckoutInput) {
      const tx_ref = `${order.id}-${order.idempotencyKey.slice(0, 8)}`;
      const r = await callJson<{ status: string; data: { link: string } }>(http, {
        method: "POST", url: `${BASE}/payments`, headers,
        body: JSON.stringify({
          tx_ref, amount: minorToMajor(order.amountMinor, order.currency), currency: order.currency,
          redirect_url: successUrl, customer: { email }, customizations: { title: "Uniplanr", description },
          meta: { order_id: order.id },
        }),
      });
      if (r.status !== "success") throw new ProviderError("Flutterwave payment link failed");
      return { providerRef: tx_ref, redirectUrl: r.data.link };
    },

    verifyWebhook({ headers: h, rawBody }) {
      const secret = creds.webhookSecret;
      const v3 = h["verif-hash"];
      const v4 = h["flutterwave-signature"];
      if (!secret) throw new SignatureError();
      const okV3 = !!v3 && safeEqual(v3, secret);
      const okV4 = !!v4 && safeEqual(v4, createHmac("sha256", secret).update(rawBody, "utf8").digest("base64"));
      if (!okV3 && !okV4) throw new SignatureError();

      const ev = JSON.parse(rawBody) as Record<string, any>;
      // v4: { id: "wbk_..", type, data:{ id:"chg_..", reference, status, amount, currency } }
      if (typeof ev.type === "string") {
        const d = ev.data ?? {};
        const base = { provider: "flutterwave" as const, eventId: String(ev.id ?? `${ev.type}:${d.id}:${d.status}`) };
        if (ev.type === "charge.completed" && d.status === "succeeded")
          return { ...base, type: "payment_succeeded", providerRef: d.reference, amountMinor: majorToMinor(d.amount, d.currency), currency: d.currency };
        if (ev.type === "charge.completed" && d.status === "failed") return { ...base, type: "payment_failed", providerRef: d.reference };
        return { ...base, type: "ignored" };
      }
      // v3: { event, data:{ id, tx_ref, status, amount, currency } }
      const d = ev.data ?? {};
      const base = { provider: "flutterwave" as const, eventId: `${ev.event}:${d.id}:${d.status}` };
      if (ev.event === "charge.completed" && d.status === "successful")
        return { ...base, type: "payment_succeeded", providerRef: d.tx_ref, amountMinor: majorToMinor(d.amount, d.currency), currency: d.currency, orderId: d.meta?.order_id };
      if (ev.event === "charge.completed") return { ...base, type: "payment_failed", providerRef: d.tx_ref };
      return { ...base, type: "ignored" };
    },

    async refund(order, amountMinor) {
      // v3 refunds are by Flutterwave transaction id: resolve it from the tx_ref first.
      const t = await callJson<{ data: { id: number } }>(http, { method: "GET", url: `${BASE}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(order.providerRef ?? "")}`, headers });
      const r = await callJson<{ status: string; data: { id: number } }>(http, {
        method: "POST", url: `${BASE}/transactions/${t.data.id}/refund`, headers,
        body: JSON.stringify(amountMinor !== null ? { amount: minorToMajor(amountMinor, order.currency) } : {}),
      });
      if (r.status !== "success") throw new ProviderError("Flutterwave refund failed");
      return { outcome: "submitted" as const, providerRefundRef: String(r.data.id) };
    },

    async status(order): Promise<ProviderTxn | null> {
      if (!order.providerRef) return null;
      const res = await http({ method: "GET", url: `${BASE}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(order.providerRef)}`, headers });
      if (res.status === 404) return null;
      const j = JSON.parse(res.body) as { status: string; data?: any };
      if (j.status !== "success" || !j.data) return null; // unknown reference reports status "error"
      return toTxn(j.data);
    },

    async reconcile({ from, to }) {
      const day = (d: Date) => d.toISOString().slice(0, 10);
      const out: ProviderTxn[] = [];
      for (let page = 1; ; page++) {
        const r = await callJson<{ data: any[]; meta: { page_info: { total_pages: number } } }>(http, {
          method: "GET", url: `${BASE}/transactions?from=${day(from)}&to=${day(to)}&page=${page}`, headers,
        });
        out.push(...r.data.map(toTxn));
        if (page >= (r.meta?.page_info?.total_pages ?? 1)) break;
      }
      return out;
    },

    async testConnection() {
      const t = new Date().toISOString().slice(0, 10);
      const res = await http({ method: "GET", url: `${BASE}/transactions?from=${t}&to=${t}`, headers });
      return res.status === 401 || res.status === 403 ? { ok: false, detail: "Invalid key" } : { ok: res.status < 400, mode: creds.mode };
    },
  };
}

function toTxn(d: any): ProviderTxn {
  const map: Record<string, ProviderTxn["status"]> = { successful: "paid", failed: "failed" };
  return { providerRef: d.tx_ref, orderId: d.meta?.order_id, status: map[d.status] ?? "pending", amountMinor: majorToMinor(d.amount, d.currency), currency: d.currency };
}
