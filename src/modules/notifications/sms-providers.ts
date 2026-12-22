import { createHmac, timingSafeEqual } from "node:crypto";
import type { Receipt, SendResult, SmsAdapter, SmsMessage } from "./adapters";

/**
 * Real SMS adapters. Credentials come from the caller (environment), never from the repository, and are never logged. The message
 * body and the phone number are personal data: no error text here ever includes either (status code and provider error code only).
 */

export interface TwilioOptions {
  accountSid: string;
  authToken: string;
  /** Either a Messaging Service (preferred: handles sender selection and STOP) or a single sending number. */
  messagingServiceSid?: string;
  from?: string;
  /** Public URL Twilio posts delivery status to, e.g. https://app.example/api/webhooks/twilio */
  statusCallbackUrl?: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

export class TwilioSmsAdapter implements SmsAdapter {
  readonly name = "twilio";
  constructor(private o: TwilioOptions) {
    if (!o.messagingServiceSid && !o.from) throw new Error("twilio: set a messaging service SID or a from number");
  }
  async send(m: SmsMessage): Promise<SendResult> {
    const f = this.o.fetch ?? fetch;
    const form = new URLSearchParams({ To: m.to, Body: m.body });
    if (this.o.messagingServiceSid) form.set("MessagingServiceSid", this.o.messagingServiceSid);
    else form.set("From", this.o.from!);
    if (this.o.statusCallbackUrl) form.set("StatusCallback", this.o.statusCallbackUrl);
    let res: Response;
    try {
      res = await f(`${this.o.baseUrl ?? "https://api.twilio.com"}/2010-04-01/Accounts/${encodeURIComponent(this.o.accountSid)}/Messages.json`, {
        method: "POST",
        headers: { authorization: `Basic ${Buffer.from(`${this.o.accountSid}:${this.o.authToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded", "idempotency-key": m.idempotencyKey },
        body: form,
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
      });
    } catch (e) { return { ok: false, retryable: true, error: `network: ${e instanceof Error ? e.name : "error"}` }; }
    const j = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; price?: string };
    if (res.ok && j.sid) return { ok: true, providerMessageId: j.sid };
    // 21610 = the recipient replied STOP to this sender: never retry, the service records the opt-out
    const code = typeof j.code === "number" ? j.code : undefined;
    return { ok: false, retryable: code !== 21610 && (res.status === 429 || res.status >= 500), error: `twilio ${res.status}${code ? ` ${code}` : ""}` };
  }
}

/** Twilio webhook signature: base64 HMAC-SHA1 of the full URL followed by each POST parameter (sorted by name) as name+value. */
export function twilioSignature(url: string, params: Record<string, string>, authToken: string): string {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(data).digest("base64");
}
export function verifyTwilioSignature(url: string, params: Record<string, string>, given: string | null, authToken: string): boolean {
  if (!given) return false;
  const a = Buffer.from(twilioSignature(url, params, authToken)), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Twilio webhook form fields -> what the notifications service understands. One request is either an inbound message or a status callback. */
export function parseTwilioWebhook(p: Record<string, string>, now: Date): { inbound?: { from: string; body: string }; receipt?: Receipt } {
  if (p.MessageStatus && p.MessageSid) {
    const map: Record<string, Receipt["status"] | undefined> = { delivered: "delivered", failed: "failed", undelivered: "bounced" };
    const status = map[p.MessageStatus];
    return status ? { receipt: { provider: "twilio", providerMessageId: p.MessageSid, status, at: now, ...(p.ErrorCode ? { error: `twilio ${p.ErrorCode}` } : {}) } } : {};
  }
  if (p.From && typeof p.Body === "string") return { inbound: { from: p.From, body: p.Body } };
  return {};
}

export interface TermiiOptions {
  apiKey: string;
  senderId: string;
  /** "generic" for most traffic; "dnd" delivers to numbers on Nigeria's Do-Not-Disturb list (needs a registered sender ID). */
  channel?: "generic" | "dnd";
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Termii (Nigeria and wider Africa). Built to Termii's public API description and covered by tests against a fake HTTP layer; it has not
 * been exercised against the live service. Termii does not forward replies to sender-ID messages, so STOP cannot arrive by SMS for this
 * route: opt-out is the in-app setting and support. The API key travels in the request body, as Termii requires.
 */
export class TermiiSmsAdapter implements SmsAdapter {
  readonly name = "termii";
  constructor(private o: TermiiOptions) {}
  async send(m: SmsMessage): Promise<SendResult> {
    const f = this.o.fetch ?? fetch;
    let res: Response;
    try {
      res = await f(`${this.o.baseUrl ?? "https://api.ng.termii.com"}/api/sms/send`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ api_key: this.o.apiKey, to: m.to.replace(/^\+/, ""), from: this.o.senderId, sms: m.body, type: "plain", channel: this.o.channel ?? "generic" }),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
      });
    } catch (e) { return { ok: false, retryable: true, error: `network: ${e instanceof Error ? e.name : "error"}` }; }
    const j = (await res.json().catch(() => ({}))) as { message_id?: string; code?: string; message?: string };
    if (res.ok && j.message_id) return { ok: true, providerMessageId: j.message_id };
    return { ok: false, retryable: res.status === 429 || res.status >= 500, error: `termii ${res.status}` };
  }
}
