import type { EmailAdapter, EmailMessage, Receipt, SendResult } from "./adapters";

export interface BrevoOptions {
  apiKey: string;
  senderEmail: string;
  senderName?: string;
  /** injectable for tests; defaults to global fetch */
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

/** Real Brevo transactional email (POST /v3/smtp/email). The key is only ever read from the caller (env or encrypted settings). */
export class BrevoEmailAdapter implements EmailAdapter {
  readonly name = "brevo";
  constructor(private o: BrevoOptions) {}

  async send(m: EmailMessage): Promise<SendResult> {
    const f = this.o.fetch ?? fetch;
    const body = {
      sender: { email: this.o.senderEmail, name: this.o.senderName ?? "Uniplanr" },
      to: [{ email: m.to }],
      subject: m.subject,
      textContent: m.text,
      ...(m.html ? { htmlContent: m.html } : {}),
      ...(m.tags?.length ? { tags: m.tags } : {}),
      headers: { "X-Idempotency-Key": m.idempotencyKey, ...(m.unsubscribeUrl ? { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}) },
    };
    let res: Response;
    try {
      res = await f(`${this.o.baseUrl ?? "https://api.brevo.com"}/v3/smtp/email`, {
        method: "POST",
        headers: { "api-key": this.o.apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
      });
    } catch (e) {
      return { ok: false, retryable: true, error: `network: ${e instanceof Error ? e.name : "error"}` };
    }
    if (res.ok) {
      const j = (await res.json().catch(() => ({}))) as { messageId?: string };
      return { ok: true, providerMessageId: normalizeMessageId(j.messageId ?? m.idempotencyKey) };
    }
    // never echo the response body (could contain addresses); status is enough
    return { ok: false, retryable: res.status === 429 || res.status >= 500, error: `brevo ${res.status}` };
  }
}

export const normalizeMessageId = (id: string) => id.trim().replace(/^<|>$/g, "");

/** Brevo transactional webhook event -> receipt. Unknown events are ignored. */
export function brevoEventsToReceipts(payload: unknown, provider = "brevo"): Receipt[] {
  const list = Array.isArray(payload) ? payload : [payload];
  const map: Record<string, Receipt["status"]> = {
    delivered: "delivered", opened: "opened", unique_opened: "opened", proxy_open: "opened", click: "clicked", clicks: "clicked",
    hard_bounce: "bounced", soft_bounce: "bounced", blocked: "bounced", invalid_email: "bounced", spam: "bounced", complaint: "bounced",
    error: "failed", deferred: "failed",
  };
  const out: Receipt[] = [];
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    const ev = e as Record<string, unknown>;
    const status = map[String(ev.event ?? "")];
    const id = ev["message-id"] ?? ev.messageId;
    if (!status || typeof id !== "string") continue;
    const ts = typeof ev.ts_event === "number" ? ev.ts_event * 1000 : typeof ev.date === "string" ? Date.parse(ev.date) : Date.now();
    out.push({ provider, providerMessageId: normalizeMessageId(id), status, at: new Date(Number.isNaN(ts) ? Date.now() : ts), error: typeof ev.reason === "string" ? ev.reason.slice(0, 200) : undefined });
  }
  return out;
}
