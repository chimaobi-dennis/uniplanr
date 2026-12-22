import { warnStartup } from "@/lib/warnings";
import { FakeEmailAdapter, FakeSmsAdapter, SmsRouter, type EmailAdapter } from "./adapters";
import { BrevoEmailAdapter } from "./brevo";
import { createTransactionalMailer } from "./transactional";

export interface ProviderEnv {
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
}

/** Brevo when a key is configured (env or decrypted settings passed in), the fake otherwise. SMS is fake-only for now. */
export function createProviders(env: ProviderEnv, opts: { fetch?: typeof fetch; apiKeyOverride?: string } = {}) {
  const key = opts.apiKeyOverride ?? env.BREVO_API_KEY;
  const email: EmailAdapter = key ? new BrevoEmailAdapter({ apiKey: key, senderEmail: env.BREVO_SENDER_EMAIL ?? "no-reply@uniplanr.app", senderName: env.BREVO_SENDER_NAME, fetch: opts.fetch }) : new FakeEmailAdapter();
  if (!key && process.env.NODE_ENV === "production") warnStartup("notifications: BREVO_API_KEY is not set: emails go to the fake mailer and are not delivered");
  const smsA = new FakeSmsAdapter("fake-a");
  const smsB = new FakeSmsAdapter("fake-b");
  const router = new SmsRouter({ "fake-a": smsA, "fake-b": smsB });
  return {
    emailMode: key ? ("brevo" as const) : ("fake" as const),
    email,
    smsRouter: router,
    smsAdapters: { a: smsA, b: smsB },
    mailer: createTransactionalMailer(email),
    /** SmsPort for accounts (phone verification codes). Throws when the country is unroutable. */
    sms: {
      async send(to: string, text: string): Promise<void> {
        const r = router.resolve(to, text);
        if (!r) throw new Error("sms: country not supported");
        const res = await r.adapter.send({ to, body: text, country: r.route.country, senderId: r.route.senderId, idempotencyKey: crypto.randomUUID() });
        if (!res.ok) throw new Error(`sms not sent: ${res.error}`);
      },
    },
  };
}
