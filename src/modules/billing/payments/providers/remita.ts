import {
  ProviderError,
  type CheckoutInput, type HttpFn, type PaymentProvider, type ProviderCredentials, type ProviderTxn,
} from "../types";
import { callJson } from "../util";

/**
 * Remita adapter: SKELETON, deliberately conservative.
 *
 * Remita's public developer docs were stubs ("Content coming soon") at
 * implementation time, so request/response field names below follow the
 * documented ENDPOINT paths only (api/overview.mdx in RemitaNet/developer-docs):
 *   POST {base}/api/v1/checkout/initialize          (secret key)
 *   GET  {base}/api/v1/checkout/verify/:reference   (secret key)
 * Field names, auth header, amount unit and status values are UNVERIFIED and
 * MUST be confirmed against Remita's integration pack and sandbox
 * (https://api-checkout-qa.systemspecsng.com) before this adapter is enabled.
 * It is off until an admin enables it, and the owner decides whether Remita is
 * still needed (WS-L brief).
 *
 * Trust model: no signature scheme is documented, so a notification is only a
 * trigger (`requiresConfirmation`); the order service confirms with status()
 * before marking anything paid. Refunds: no documented API => manual.
 */
const BASES = { test: "https://api-checkout-qa.systemspecsng.com", live: "https://api.remita.net" };

export function createRemita(creds: ProviderCredentials, http: HttpFn): PaymentProvider {
  const base = BASES[creds.mode];
  const headers = { Authorization: `Bearer ${creds.secretKey}`, "Content-Type": "application/json" };

  return {
    key: "remita",
    capabilities: () => ({ currencies: ["NGN"], countries: ["NG"], methods: ["card", "bank_transfer", "ussd"] }),

    async createCheckout({ order, email, successUrl }: CheckoutInput) {
      const reference = `${order.id}-${order.idempotencyKey.slice(0, 8)}`;
      const r = await callJson<{ data?: { redirectUrl?: string; reference?: string }; redirectUrl?: string }>(http, {
        method: "POST", url: `${base}/api/v1/checkout/initialize`, headers,
        body: JSON.stringify({ reference, amount: order.amountMinor / 100, currency: order.currency, email, callbackUrl: successUrl, metadata: { order_id: order.id } }),
      });
      const url = r.data?.redirectUrl ?? r.redirectUrl;
      if (!url) throw new ProviderError("Remita did not return a redirect URL");
      return { providerRef: reference, redirectUrl: url };
    },

    verifyWebhook({ rawBody }) {
      // No documented signature: accept as a hint only, confirm via the API.
      const b = JSON.parse(rawBody) as { reference?: string; rrr?: string; status?: string };
      const ref = b.reference ?? b.rrr;
      return { provider: "remita", eventId: `notify:${ref}:${b.status ?? ""}`, type: "payment_succeeded", providerRef: ref, requiresConfirmation: true };
    },

    async refund(order) {
      void order;
      return { outcome: "manual" as const };
    },

    async status(order): Promise<ProviderTxn | null> {
      if (!order.providerRef) return null;
      const res = await http({ method: "GET", url: `${base}/api/v1/checkout/verify/${encodeURIComponent(order.providerRef)}`, headers });
      if (res.status === 404) return null;
      if (res.status >= 400) throw new ProviderError(`Remita ${res.status}`, res.status);
      const j = JSON.parse(res.body) as { data?: { status?: string; amount?: number; currency?: string } };
      const s = (j.data?.status ?? "").toLowerCase();
      const status = ["successful", "success", "paid", "completed", "00"].includes(s) ? "paid" : ["failed", "declined"].includes(s) ? "failed" : "pending";
      return { providerRef: order.providerRef, orderId: order.id, status, amountMinor: Math.round((j.data?.amount ?? 0) * 100), currency: j.data?.currency ?? "NGN" };
    },

    // No documented list endpoint: reconcile by verifying each pending order (done by the order service).
    async reconcile() {
      return [];
    },

    async testConnection() {
      const res = await http({ method: "GET", url: `${base}/api/v1/checkout/verify/uniplanr-connection-test`, headers });
      if (res.status === 401 || res.status === 403) return { ok: false, detail: "Invalid credentials" };
      return { ok: true, mode: creds.mode };
    },
  };
}
