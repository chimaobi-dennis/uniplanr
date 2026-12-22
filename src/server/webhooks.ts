import { createHash, timingSafeEqual } from "node:crypto";
import type { Container } from "./container";
import type { ProviderReceipt } from "./ports";
import { logger } from "@/lib/log/logger";
import { POLICIES, rateLimiter, tooManyRequests } from "@/lib/rate-limit";
import { parseTwilioWebhook, verifyTwilioSignature } from "@/modules/notifications";

export const PAYMENT_PROVIDERS = ["stripe", "paystack", "flutterwave", "remita"] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];
export const MAX_WEBHOOK_BYTES = 1_000_000;

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Short-lived per-instance memo of successfully handled deliveries (same provider + exact body): retries return at once, without re-verifying. The durable guard is billing's (provider, eventId) store. */
export function createDedupe(ttlMs = 10 * 60_000, max = 2000, now: () => number = Date.now) {
  const m = new Map<string, number>();
  return {
    seen(key: string) { const t = m.get(key); if (t === undefined) return false; if (now() - t > ttlMs) { m.delete(key); return false; } return true; },
    add(key: string) { if (m.size >= max) m.delete(m.keys().next().value as string); m.set(key, now()); },
  };
}
const dedupe = createDedupe();
const bodyKey = (provider: string, raw: string) => `${provider}:${createHash("sha256").update(raw).digest("hex")}`;

async function readRaw(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_WEBHOOK_BYTES) return null;
  const raw = await req.text(); // RAW body: never req.json(), the signature covers the exact bytes
  return Buffer.byteLength(raw) > MAX_WEBHOOK_BYTES ? null : raw;
}
const headerRecord = (h: Headers) => Object.fromEntries([...h.entries()].map(([k, v]) => [k.toLowerCase(), v]));

export async function handlePaymentWebhook(c: Container, provider: PaymentProviderName, req: Request, memo = dedupe): Promise<Response> {
  // Cheap flood guard before any parsing or signature work. Generous: providers retry in bursts and share a few source addresses.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const rl = await rateLimiter().consume(`webhook:${provider}:${ip}`, POLICIES.webhook.limit, POLICIES.webhook.windowMs);
  if (!rl.allowed) return tooManyRequests(rl);
  const raw = await readRaw(req);
  if (raw === null) return json(413, { ok: false, error: "payload_too_large" });
  const key = bodyKey(provider, raw);
  if (memo.seen(key)) return json(200, { ok: true, duplicate: true });
  const handle = c.hooks.billing.handleWebhook;
  if (!handle) {
    return c.modes.billing === "fake" ? json(202, { ok: true, handled: false, reason: "billing_fake" }) : json(503, { ok: false, error: "billing_webhooks_unavailable" });
  }
  try {
    const out = await handle(provider, { headers: headerRecord(req.headers), rawBody: raw });
    if (out.handled) { memo.add(key); return json(200, { ok: true, action: out.action }); }
    if (out.reason === "bad_signature") return json(400, { ok: false, error: "bad_signature" });
    return json(202, { ok: true, handled: false, reason: out.reason }); // e.g. provider disabled: acknowledge so the provider stops retrying
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "SignatureError") return json(400, { ok: false, error: "bad_signature" });
    if (name === "ProviderUnavailableError") return json(503, { ok: false, error: "provider_unavailable" });
    logger.error("webhook.payment_handler_failed", { provider, name }); // never log the body or headers
    return json(500, { ok: false, error: "internal" }); // provider will retry; the handler is idempotent
  }
}

// ---- Brevo transactional email events ----
const BREVO_STATUS: Record<string, ProviderReceipt["status"] | undefined> = {
  delivered: "delivered", opened: "opened", unique_opened: "opened", click: "clicked",
  hard_bounce: "bounced", blocked: "bounced", invalid_email: "bounced", soft_bounce: "failed", error: "failed", spam: "failed",
};
export function parseBrevoEvents(payload: unknown): ProviderReceipt[] {
  const items = Array.isArray(payload) ? payload : [payload];
  const out: ProviderReceipt[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const e = it as Record<string, unknown>;
    const status = typeof e.event === "string" ? BREVO_STATUS[e.event] : undefined;
    const id = e["message-id"] ?? e.messageId;
    if (!status || typeof id !== "string") continue;
    const ts = typeof e.ts_event === "number" ? e.ts_event * 1000 : typeof e.date === "string" ? Date.parse(e.date) : Date.now();
    out.push({ provider: "brevo", providerMessageId: id, status, at: new Date(Number.isFinite(ts) ? ts : Date.now()), ...(status === "bounced" || status === "failed" ? { error: String(e.reason ?? e.event) } : {}) });
  }
  return out;
}
function secretMatches(given: string | null, expected: string): boolean {
  const a = Buffer.from(given ?? ""), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Brevo webhook: configure the webhook with a custom header `Authorization: Bearer <BREVO_WEBHOOK_SECRET>`. */
export async function handleBrevoWebhook(c: Container, req: Request, env: Record<string, string | undefined> = process.env): Promise<Response> {
  const secret = env.BREVO_WEBHOOK_SECRET;
  if (!secret) return json(503, { ok: false, error: "brevo_webhook_not_configured" });
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!secretMatches(bearer, secret)) return json(401, { ok: false, error: "unauthorized" });
  const raw = await readRaw(req);
  if (raw === null) return json(413, { ok: false, error: "payload_too_large" });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json(400, { ok: false, error: "invalid_json" }); }
  const receipts = parseBrevoEvents(payload);
  if (!receipts.length) return json(200, { ok: true, applied: 0 });
  const apply = c.hooks.notifications.applyReceipts;
  if (!apply) return c.modes.notifications === "fake" ? json(202, { ok: true, applied: 0, reason: "notifications_fake" }) : json(503, { ok: false, error: "receipts_unavailable" });
  await apply(receipts); // downstream ranks statuses, so replays and out-of-order events are harmless
  return json(200, { ok: true, applied: receipts.length });
}

/**
 * Twilio webhook (inbound replies and delivery status), one URL: set it as the messaging service's inbound URL and as the status callback.
 * The signature covers the exact public URL (`APP_URL` + path) and every form field, so a request that was not signed by Twilio with our
 * auth token is refused before anything is read from it. Replies are answered with an empty TwiML document.
 */
export async function handleTwilioWebhook(c: Container, req: Request, env: Record<string, string | undefined> = process.env): Promise<Response> {
  const token = env.TWILIO_AUTH_TOKEN, base = env.APP_URL;
  if (!token || !base) return json(503, { ok: false, error: "twilio_webhook_not_configured" });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const rl = await rateLimiter().consume(`webhook:twilio:${ip}`, POLICIES.webhook.limit, POLICIES.webhook.windowMs);
  if (!rl.allowed) return tooManyRequests(rl);
  const raw = await readRaw(req);
  if (raw === null) return json(413, { ok: false, error: "payload_too_large" });
  const params = Object.fromEntries(new URLSearchParams(raw).entries());
  if (!verifyTwilioSignature(`${base.replace(/\/$/, "")}/api/webhooks/twilio`, params, req.headers.get("x-twilio-signature"), token)) return json(400, { ok: false, error: "bad_signature" });
  const parsed = parseTwilioWebhook(params, new Date());
  if (parsed.inbound) {
    const inbound = c.hooks.notifications.handleSmsInbound;
    if (inbound) await inbound(parsed.inbound.from, parsed.inbound.body);
  }
  if (parsed.receipt) await c.hooks.notifications.applyReceipts?.([parsed.receipt]);
  return new Response("<Response/>", { status: 200, headers: { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" } });
}
