import { describe, expect, it, vi } from "vitest";
import { BrevoEmailAdapter, brevoEventsToReceipts } from "../brevo";
import { createProviders } from "../providers";
import { renderTransactional, TRANSACTIONAL_TEMPLATES } from "../transactional";

const mkFetch = (status: number, body: unknown = { messageId: "<abc@smtp-relay.brevo.com>" }) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("BrevoEmailAdapter (fake fetch, no network)", () => {
  const send = (f: typeof fetch) => new BrevoEmailAdapter({ apiKey: "test-key", senderEmail: "no-reply@example.test", fetch: f }).send({ to: "ada@example.test", subject: "S", text: "T", idempotencyKey: "k1", unsubscribeUrl: "https://x.test/u/1" });
  it("posts the right request and normalizes the message id", async () => {
    const f = mkFetch(201);
    const r = await send(f as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, providerMessageId: "abc@smtp-relay.brevo.com" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("test-key");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ to: [{ email: "ada@example.test" }], subject: "S", textContent: "T", headers: { "List-Unsubscribe": "<https://x.test/u/1>" } });
  });
  it("classifies errors: 5xx/429/network retryable, other 4xx permanent; no response body leaks", async () => {
    expect(await send(mkFetch(503) as unknown as typeof fetch)).toEqual({ ok: false, retryable: true, error: "brevo 503" });
    expect(await send(mkFetch(429) as unknown as typeof fetch)).toMatchObject({ retryable: true });
    expect(await send(mkFetch(400, { message: "bad ada@example.test" }) as unknown as typeof fetch)).toEqual({ ok: false, retryable: false, error: "brevo 400" });
    const boom = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await send(boom as unknown as typeof fetch)).toMatchObject({ ok: false, retryable: true });
  });
});

describe("Brevo webhook events", () => {
  it("maps events to receipts and ignores unknown ones", () => {
    const r = brevoEventsToReceipts([
      { event: "delivered", "message-id": "<m1@x>", ts_event: 1_700_000_000 },
      { event: "unique_opened", "message-id": "<m1@x>" },
      { event: "hard_bounce", "message-id": "<m2@x>", reason: "mailbox full" },
      { event: "request", "message-id": "<m3@x>" },
      { event: "click" },
    ]);
    expect(r.map((x) => [x.providerMessageId, x.status])).toEqual([["m1@x", "delivered"], ["m1@x", "opened"], ["m2@x", "bounced"]]);
    expect(r[0]!.at.getTime()).toBe(1_700_000_000_000);
  });
});

describe("transactional mail + provider selection", () => {
  it("renders every account template with the policy footer", () => {
    const data = { verifyUrl: "https://a.test/v?t=1", resetUrl: "https://a.test/r", loginUrl: "https://a.test/l", confirmUrl: "https://a.test/c", inviteUrl: "https://a.test/i" };
    for (const t of TRANSACTIONAL_TEMPLATES) {
      const r = renderTransactional(t, data);
      expect(r.subject.length).toBeGreaterThan(3);
      expect(r.text).toContain("pay any university fees directly to the university");
    }
    expect(renderTransactional("verify_email", data).html).toContain('<a href="https://a.test/v?t=1">');
  });
  it("uses the fake without a key, Brevo with one", async () => {
    const fake = createProviders({});
    expect(fake.emailMode).toBe("fake");
    await fake.mailer.send({ to: "a@example.test", template: "verify_email", data: { verifyUrl: "https://a.test" } });
    expect((fake.email as unknown as { sent: unknown[] }).sent).toHaveLength(1);
    const f = mkFetch(201);
    const real = createProviders({ BREVO_API_KEY: "k" }, { fetch: f as unknown as typeof fetch });
    expect(real.emailMode).toBe("brevo");
    await real.mailer.send({ to: "a@example.test", template: "password_reset", data: { resetUrl: "https://a.test/r" } });
    expect(f).toHaveBeenCalledOnce();
  });
  it("mailer throws when the provider fails; sms port routes or throws", async () => {
    const p = createProviders({ BREVO_API_KEY: "k" }, { fetch: mkFetch(500) as unknown as typeof fetch });
    await expect(p.mailer.send({ to: "a@example.test", template: "account_deleted", data: {} })).rejects.toThrow(/mail not sent/);
    await p.sms.send("+2348012345678", "Your code is 123456");
    expect(p.smsAdapters.a.sent).toHaveLength(1);
    await expect(p.sms.send("+8613800000000", "x")).rejects.toThrow(/not supported/);
  });
});
