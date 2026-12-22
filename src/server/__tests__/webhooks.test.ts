import { describe, expect, it, vi } from "vitest";
import { createContainer, type Container } from "../container";
import { buildHealth } from "../health";
import { twilioSignature } from "@/modules/notifications";
import { MAX_WEBHOOK_BYTES, createDedupe, handleBrevoWebhook, handlePaymentWebhook, handleTwilioWebhook, parseBrevoEvents } from "../webhooks";

async function container(hooks: { billing?: object; notifications?: object } = {}, modes: "fake" | "real" = "fake"): Promise<Container> {
  const c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake" }, skipGuard: true });
  return Object.assign(c, { hooks: { billing: hooks.billing ?? {}, notifications: hooks.notifications ?? {} }, modes: { ...c.modes, billing: modes, notifications: modes } }) as Container;
}
const post = (body: string, headers: Record<string, string> = {}) => new Request("https://app.test/api/webhooks/x", { method: "POST", body, headers });

describe("payment webhooks", () => {
  it("passes the RAW body and lowercase headers to billing; duplicates are answered from memo", async () => {
    const handleWebhook = vi.fn(async () => ({ handled: true, action: "applied" }));
    const c = await container({ billing: { handleWebhook } }, "real");
    const memo = createDedupe();
    const body = '{"id":"evt_1",  "spaced":true}';
    const r1 = await handlePaymentWebhook(c, "stripe", post(body, { "Stripe-Signature": "t=1,v1=abc" }), memo);
    expect(r1.status).toBe(200);
    expect(handleWebhook).toHaveBeenCalledWith("stripe", { headers: expect.objectContaining({ "stripe-signature": "t=1,v1=abc" }), rawBody: body });
    const r2 = await handlePaymentWebhook(c, "stripe", post(body, { "Stripe-Signature": "t=1,v1=abc" }), memo);
    expect(await r2.json()).toMatchObject({ duplicate: true });
    expect(handleWebhook).toHaveBeenCalledTimes(1);
  });
  it("maps bad signature to 400 (result or thrown) and provider outage to 503, unknown errors to 500 without leaking", async () => {
    const run = async (impl: () => Promise<unknown>) => handlePaymentWebhook(await container({ billing: { handleWebhook: impl } }, "real"), "paystack", post("{}"), createDedupe());
    expect((await run(async () => ({ handled: false, reason: "bad_signature" }))).status).toBe(400);
    expect((await run(async () => { throw Object.assign(new Error("sig"), { name: "SignatureError" }); })).status).toBe(400);
    expect((await run(async () => { throw Object.assign(new Error("down"), { name: "ProviderUnavailableError" }); })).status).toBe(503);
    const r = await run(async () => { throw new Error("db password=hunter2"); });
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("hunter2");
    expect((await run(async () => ({ handled: false, reason: "provider_disabled" }))).status).toBe(202);
  });
  it("a failed delivery is not memoised, so the provider's retry is processed", async () => {
    const handleWebhook = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ handled: true, action: "applied" });
    const c = await container({ billing: { handleWebhook } }, "real");
    const memo = createDedupe();
    expect((await handlePaymentWebhook(c, "flutterwave", post("{}"), memo)).status).toBe(500);
    expect((await handlePaymentWebhook(c, "flutterwave", post("{}"), memo)).status).toBe(200);
  });
  it("rejects oversized bodies; billing missing: fake acks, real 503", async () => {
    const c = await container();
    expect((await handlePaymentWebhook(c, "remita", post("x".repeat(MAX_WEBHOOK_BYTES + 1)), createDedupe())).status).toBe(413);
    expect((await handlePaymentWebhook(c, "remita", post("{}"), createDedupe())).status).toBe(202);
    expect((await handlePaymentWebhook(await container({}, "real"), "remita", post("{}"), createDedupe())).status).toBe(503);
  });
  it("dedupe memo expires", () => {
    let t = 0; const m = createDedupe(10, 5, () => t);
    m.add("k"); expect(m.seen("k")).toBe(true); t = 11; expect(m.seen("k")).toBe(false);
  });
});

describe("brevo webhook", () => {
  const env = { BREVO_WEBHOOK_SECRET: "s3cret-token" };
  const auth = { authorization: "Bearer s3cret-token" };
  it("maps events to receipts", () => {
    const r = parseBrevoEvents([
      { event: "delivered", "message-id": "<a@x>", ts_event: 1_800_000_000 }, { event: "hard_bounce", "message-id": "<b@x>", reason: "mailbox full" },
      { event: "request", "message-id": "<c@x>" }, { event: "click" }, "junk",
    ]);
    expect(r.map((x) => [x.providerMessageId, x.status])).toEqual([["<a@x>", "delivered"], ["<b@x>", "bounced"]]);
    expect(r[1]!.error).toBe("mailbox full");
  });
  it("requires the shared secret (constant time), 503 when unset", async () => {
    const c = await container({ notifications: { applyReceipts: vi.fn() } }, "real");
    expect((await handleBrevoWebhook(c, post("[]"), {})).status).toBe(503);
    expect((await handleBrevoWebhook(c, post("[]"), env)).status).toBe(401);
    expect((await handleBrevoWebhook(c, post("[]", { authorization: "Bearer wrong-token!" }), env)).status).toBe(401);
    expect((await handleBrevoWebhook(c, post("[]", auth), env)).status).toBe(200);
  });
  it("applies receipts through notifications; replays are harmless because statuses are ranked downstream", async () => {
    const applyReceipts = vi.fn(async () => undefined);
    const c = await container({ notifications: { applyReceipts } }, "real");
    const body = JSON.stringify({ event: "delivered", "message-id": "<a@x>" });
    expect(await (await handleBrevoWebhook(c, post(body, auth), env)).json()).toMatchObject({ applied: 1 });
    await handleBrevoWebhook(c, post(body, auth), env);
    expect(applyReceipts).toHaveBeenCalledTimes(2);
    expect((await handleBrevoWebhook(c, post("{not json", auth), env)).status).toBe(400);
  });
});

describe("health", () => {
  it("reports modes, db mode and wiring without secrets", async () => {
    const c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake", AUTH_SECRET: "super-secret-value-super-secret-value", DATABASE_URL: "" }, skipGuard: true });
    const h = await buildHealth(c, {});
    expect(h.status).toBe("ok");
    expect(h.modules.ai).toBe("fake");
    expect(h.db).toMatchObject({ mode: "memory", schema: "uniplanr" });
    expect(JSON.stringify(h)).not.toContain("super-secret");
    await c.dispose();
  });
  it("is down when prisma is unreachable and degraded when real modules are memory-backed", async () => {
    const c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake" }, skipGuard: true });
    const down = await buildHealth({ ...c, db: { mode: "prisma", schema: "uniplanr", ping: async () => ({ reachable: false, schemaPresent: false, latencyMs: 1 }) } } as unknown as Container, {});
    expect(down.status).toBe("down");
    expect((await buildHealth({ ...c, memoryBacked: ["chat"], problems: () => [] } as unknown as Container, {})).status).toBe("degraded");
    await c.dispose();
  });

  it("D8: in production, missing optional secrets give status degraded with a warnings list, not down", async () => {
    const c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake" }, skipGuard: true });
    const modes = Object.fromEntries(Object.keys(c.modes).map((k) => [k, "real"]));
    const prod = { ...c, appEnv: "production", modes, memoryBacked: ["matching"], problems: () => [] } as unknown as Container;
    const h = await buildHealth(prod, { DATABASE_URL: "postgres://u:p@h/db", CRYPTO_MASTER_KEY: "k" });
    expect(h.status).toBe("degraded");
    expect(h.productionBlockers).toEqual([]);
    expect(h.warnings.join("\n")).toContain("notifications:");
    expect(JSON.stringify(h)).not.toContain("postgres://");
    await c.dispose();
  });
});

describe("webhook flood guard", () => {
  it("answers 429 with Retry-After once one source exceeds the per-minute budget, before touching the body or billing", async () => {
    const handleWebhook = vi.fn(async () => ({ handled: true, action: "applied" }));
    const c = await container({ billing: { handleWebhook } }, "real");
    const send = (i: number) => handlePaymentWebhook(c, "stripe", new Request("https://app.test/api/webhooks/stripe", { method: "POST", body: `{"n":${i}}`, headers: { "x-forwarded-for": "203.0.113.77, 10.0.0.1" } }), createDedupe());
    let last: Response | undefined;
    for (let i = 0; i < 301; i++) last = await send(i);
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(handleWebhook).toHaveBeenCalledTimes(300);
    const other = await handlePaymentWebhook(c, "stripe", new Request("https://app.test/api/webhooks/stripe", { method: "POST", body: "{}", headers: { "x-forwarded-for": "198.51.100.5" } }), createDedupe());
    expect(other.status).toBe(200); // another source is unaffected
  });
});

describe("Twilio webhook", () => {
  const env = { TWILIO_AUTH_TOKEN: "tok", APP_URL: "https://app.test" };
  const URL_ = "https://app.test/api/webhooks/twilio";
  const signed = (params: Record<string, string>, token = "tok") => new Request(URL_, { method: "POST", body: new URLSearchParams(params).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature(URL_, params, token) } });
  it("is closed until configured, and refuses an unsigned or wrongly signed request before reading anything", async () => {
    const c = await container();
    expect((await handleTwilioWebhook(c, signed({ From: "+1", Body: "STOP" }), {})).status).toBe(503);
    expect((await handleTwilioWebhook(c, new Request(URL_, { method: "POST", body: "From=%2B1&Body=STOP" }), env)).status).toBe(400);
    expect((await handleTwilioWebhook(c, signed({ From: "+1", Body: "STOP" }, "wrong"), env)).status).toBe(400);
  });
  it("a signed STOP reaches the notifications service as an inbound message; a status callback becomes a receipt", async () => {
    const handleSmsInbound = vi.fn(async () => undefined), applyReceipts = vi.fn(async () => undefined);
    const c = await container({ notifications: { handleSmsInbound, applyReceipts } });
    const r1 = await handleTwilioWebhook(c, signed({ From: "+2348012345678", Body: "STOP", MessageSid: "SM9" }), env);
    expect(r1.status).toBe(200); expect(await r1.text()).toBe("<Response/>");
    expect(handleSmsInbound).toHaveBeenCalledWith("+2348012345678", "STOP");
    await handleTwilioWebhook(c, signed({ MessageSid: "SM1", MessageStatus: "delivered" }), env);
    expect(applyReceipts).toHaveBeenCalledWith([expect.objectContaining({ provider: "twilio", providerMessageId: "SM1", status: "delivered" })]);
  });
});
