import { getContainer } from "@/server/container";
import { PAYMENT_PROVIDERS, handleBrevoWebhook, handlePaymentWebhook, handleTwilioWebhook, type PaymentProviderName } from "@/server/webhooks";

// POST /api/webhooks/{stripe|paystack|flutterwave|remita|brevo|twilio}. The body is read raw; signatures are verified by billing (WS-L).
export async function POST(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (provider !== "brevo" && provider !== "twilio" && !(PAYMENT_PROVIDERS as readonly string[]).includes(provider)) return Response.json({ ok: false, error: "unknown_provider" }, { status: 404 });
  const container = await getContainer();
  if (provider === "twilio") return handleTwilioWebhook(container, req);
  return provider === "brevo" ? handleBrevoWebhook(container, req) : handlePaymentWebhook(container, provider as PaymentProviderName, req);
}
