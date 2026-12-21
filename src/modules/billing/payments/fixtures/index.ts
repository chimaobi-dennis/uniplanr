/**
 * Synthetic webhook/API fixtures shaped from each provider's official docs
 * (no real data). Paystack's newer signature header and the Remita bodies are
 * UNVERIFIED against live docs; see docs/workstreams/status/WS-L.md.
 */
export const stripeCheckoutCompleted = (orderId: string, amount: number, currency = "usd", id = "evt_1Synthetic0000000000000001") => ({
  id,
  object: "event",
  api_version: "2026-12-16.endive",
  created: 1798765432,
  data: {
    object: {
      id: "cs_test_a1Synthetic0000",
      object: "checkout.session",
      amount_total: amount,
      currency,
      client_reference_id: orderId,
      metadata: { order_id: orderId },
      mode: "payment",
      payment_intent: "pi_3Synthetic000",
      payment_status: "paid",
      status: "complete",
      livemode: false,
    },
  },
  livemode: false,
  pending_webhooks: 1,
  request: { id: null, idempotency_key: null },
  type: "checkout.session.completed",
});

export const stripeChargeRefunded = (orderId: string, amount: number, refunded: number, id = "evt_refund_1") => ({
  id, object: "event", type: "charge.refunded",
  data: { object: { id: "ch_1", amount, amount_refunded: refunded, currency: "usd", payment_intent: "cs_test_a1Synthetic0000", metadata: { order_id: orderId } } },
});

export const stripeDispute = (type: "charge.dispute.created" | "charge.dispute.closed", status: string, id: string) => ({
  id, object: "event", type,
  data: { object: { id: "dp_1", amount: 900, charge: "ch_1", payment_intent: "cs_test_a1Synthetic0000", status, metadata: { order_id: "x" } } },
});

export const paystackChargeSuccess = (orderId: string, ref: string, amount: number, currency = "NGN") => ({
  event: "charge.success",
  data: {
    id: 4099260516, domain: "test", status: "success", reference: ref, amount, currency,
    gateway_response: "Successful", channel: "card", metadata: { order_id: orderId },
    customer: { id: 1, email: "buyer@example.com" },
  },
});

export const flutterwaveV3Success = (txRef: string, amount: number, currency = "NGN") => ({
  event: "charge.completed",
  data: { id: 1234567, tx_ref: txRef, flw_ref: "FLW-MOCK-abc123", amount, currency, status: "successful", customer: { email: "buyer@example.com" } },
});

export const flutterwaveV4Success = (reference: string, amount: number, currency = "NGN") => ({
  id: "wbk_ExAmPlE123", timestamp: 1766400000000, type: "charge.completed",
  data: { id: "chg_ExAmPlE456", reference, amount, currency, status: "succeeded", customer: { id: "cus_1", email: "buyer@example.com" } },
});
