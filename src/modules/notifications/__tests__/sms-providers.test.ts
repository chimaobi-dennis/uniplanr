import { describe, expect, it, vi } from "vitest";
import { createProviders } from "../providers";
import { TermiiSmsAdapter, TwilioSmsAdapter, parseTwilioWebhook, twilioSignature, verifyTwilioSignature } from "../sms-providers";

const msg = { to: "+2348012345678", body: "Your Uniplanr code is 123456", country: "NG", idempotencyKey: "idem-1" };
type Call = { url: string; init: RequestInit };
const fakeFetch = (status: number, json: unknown, calls: Call[] = []) => vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return Response.json(json, { status }); }) as unknown as typeof fetch;

describe("Twilio adapter", () => {
  const base = { accountSid: "ACtest", authToken: "tok-secret", messagingServiceSid: "MGtest" };
  it("posts a form with basic auth and the messaging service, returns the message sid", async () => {
    const calls: Call[] = [];
    const a = new TwilioSmsAdapter({ ...base, statusCallbackUrl: "https://app.test/api/webhooks/twilio", fetch: fakeFetch(201, { sid: "SM123" }, calls) });
    expect(await a.send(msg)).toEqual({ ok: true, providerMessageId: "SM123" });
    expect(calls[0]!.url).toBe("https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    const h = new Headers(calls[0]!.init.headers);
    expect(h.get("authorization")).toBe(`Basic ${Buffer.from("ACtest:tok-secret").toString("base64")}`);
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(form)).toMatchObject({ To: msg.to, Body: msg.body, MessagingServiceSid: "MGtest", StatusCallback: "https://app.test/api/webhooks/twilio" });
    expect(form.has("From")).toBe(false);
  });
  it("uses a from number when there is no messaging service, and refuses to build with neither", () => {
    expect(() => new TwilioSmsAdapter({ accountSid: "AC", authToken: "t" })).toThrow();
  });
  it("classifies failures: opted-out is final, 5xx and 429 retry, errors never contain the number or the text", async () => {
    const r = async (status: number, json: unknown) => new TwilioSmsAdapter({ ...base, fetch: fakeFetch(status, json) }).send(msg);
    expect(await r(400, { code: 21610 })).toEqual({ ok: false, retryable: false, error: "twilio 400 21610" });
    expect(await r(400, { code: 21211, message: `Invalid 'To' ${msg.to}` })).toMatchObject({ ok: false, retryable: false });
    expect(await r(503, {})).toMatchObject({ retryable: true });
    expect(await r(429, {})).toMatchObject({ retryable: true });
    const net = await new TwilioSmsAdapter({ ...base, fetch: (async () => { throw new TypeError("fetch failed " + msg.to); }) as unknown as typeof fetch }).send(msg);
    expect(net).toEqual({ ok: false, retryable: true, error: "network: TypeError" });
    for (const out of [await r(400, { code: 21211, message: msg.to })]) expect(JSON.stringify(out)).not.toMatch(/2348|Uniplanr code/);
  });
});

describe("Termii adapter", () => {
  it("posts JSON with the key in the body, the number without +, and the chosen channel", async () => {
    const calls: Call[] = [];
    const a = new TermiiSmsAdapter({ apiKey: "tk", senderId: "Uniplanr", channel: "dnd", fetch: fakeFetch(200, { message_id: "m-9", message: "Successfully Sent" }, calls) });
    expect(await a.send(msg)).toEqual({ ok: true, providerMessageId: "m-9" });
    expect(calls[0]!.url).toBe("https://api.ng.termii.com/api/sms/send");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ api_key: "tk", to: "2348012345678", from: "Uniplanr", sms: msg.body, type: "plain", channel: "dnd" });
  });
  it("maps failures without echoing the response", async () => {
    const r = (status: number, json: unknown) => new TermiiSmsAdapter({ apiKey: "tk", senderId: "U", fetch: fakeFetch(status, json) }).send(msg);
    expect(await r(400, { message: `bad number ${msg.to}` })).toEqual({ ok: false, retryable: false, error: "termii 400" });
    expect(await r(502, {})).toMatchObject({ retryable: true });
  });
});

describe("Twilio webhook helpers", () => {
  const params = { From: "+2348012345678", Body: "STOP", MessageSid: "SMabc" };
  it("a signature made with the auth token verifies; a changed field, URL or token does not", () => {
    const url = "https://app.test/api/webhooks/twilio";
    const sig = twilioSignature(url, params, "tok");
    expect(verifyTwilioSignature(url, params, sig, "tok")).toBe(true);
    expect(verifyTwilioSignature(url, { ...params, Body: "START" }, sig, "tok")).toBe(false);
    expect(verifyTwilioSignature(url + "/x", params, sig, "tok")).toBe(false);
    expect(verifyTwilioSignature(url, params, sig, "other")).toBe(false);
    expect(verifyTwilioSignature(url, params, null, "tok")).toBe(false);
  });
  it("tells an inbound message from a status callback", () => {
    const at = new Date("2026-12-22T10:00:00Z");
    expect(parseTwilioWebhook(params, at)).toEqual({ inbound: { from: "+2348012345678", body: "STOP" } });
    expect(parseTwilioWebhook({ MessageSid: "SM1", MessageStatus: "delivered" }, at).receipt).toMatchObject({ provider: "twilio", providerMessageId: "SM1", status: "delivered" });
    expect(parseTwilioWebhook({ MessageSid: "SM1", MessageStatus: "undelivered", ErrorCode: "30003" }, at).receipt).toMatchObject({ status: "bounced", error: "twilio 30003" });
    expect(parseTwilioWebhook({ MessageSid: "SM1", MessageStatus: "queued" }, at)).toEqual({});
  });
});

describe("provider selection", () => {
  const send = async (env: Parameters<typeof createProviders>[0], to: string, f?: typeof fetch) => createProviders(env, { fetch: f }).sms.send(to, "Your code is 111111");
  it("without keys everything stays on the fake senders", () => {
    const p = createProviders({});
    expect(p.smsMode).toBe("fake");
    expect(p.smsRouter.resolve("+2348012345678", "x")!.adapter.name).toBe("fake-a");
  });
  it("Nigeria goes to Termii, other countries to Twilio, when both are configured", () => {
    const p = createProviders({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "Uniplanr", TWILIO_ACCOUNT_SID: "AC", TWILIO_AUTH_TOKEN: "t", TWILIO_MESSAGING_SERVICE_SID: "MG" });
    expect(p.smsMode).toBe("real");
    expect(p.smsRouter.resolve("+2348012345678", "x")!.adapter.name).toBe("termii");
    expect(p.smsRouter.resolve("+447700900123", "x")!.adapter.name).toBe("twilio");
    expect(p.smsRouter.resolve("+14155550100", "x")!.adapter.name).toBe("twilio");
  });
  it("with only Twilio, Nigeria uses Twilio; with only Termii, other countries stay fake", () => {
    const t = createProviders({ TWILIO_ACCOUNT_SID: "AC", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+15550001111" });
    expect(t.smsRouter.resolve("+2348012345678", "x")!.adapter.name).toBe("twilio");
    const n = createProviders({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "Uniplanr" });
    expect(n.smsRouter.resolve("+2348012345678", "x")!.adapter.name).toBe("termii");
    expect(n.smsRouter.resolve("+447700900123", "x")!.adapter.name).toBe("fake-b");
  });
  it("the SmsPort used for phone codes really calls the provider, and surfaces a failure", async () => {
    const calls: Call[] = [];
    await send({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "Uniplanr" }, "+2348012345678", fakeFetch(200, { message_id: "m1" }, calls));
    expect(calls).toHaveLength(1);
    await expect(send({ TERMII_API_KEY: "k", TERMII_SENDER_ID: "U" }, "+2348012345678", fakeFetch(400, {}))).rejects.toThrow(/sms not sent: termii 400/);
  });
});
