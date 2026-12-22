import { warnStartup } from "@/lib/warnings";
import { FakeEmailAdapter, FakeSmsAdapter, SmsRouter, type EmailAdapter, type SmsAdapter } from "./adapters";
import { DEFAULT_SMS_ROUTES } from "./config";
import { TermiiSmsAdapter, TwilioSmsAdapter } from "./sms-providers";
import { BrevoEmailAdapter } from "./brevo";
import { createTransactionalMailer } from "./transactional";

export interface ProviderEnv {
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  /** Twilio: the account credentials plus a Messaging Service (preferred) or a sending number. */
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_MESSAGING_SERVICE_SID?: string;
  TWILIO_FROM?: string;
  /** Termii: Nigeria first. */
  TERMII_API_KEY?: string;
  TERMII_SENDER_ID?: string;
  TERMII_CHANNEL?: string;
  /** Public base URL (for Twilio's status callback). */
  APP_URL?: string;
}

/**
 * Brevo when a key is configured (env or decrypted settings passed in), the fake otherwise.
 * SMS: a real adapter exists only when its keys are present (Termii for Nigeria, Twilio elsewhere); countries whose provider is not
 * configured stay on the fakes, so nothing is sent and nothing breaks. Routes are the default table with the provider swapped per country.
 */
export function createProviders(env: ProviderEnv, opts: { fetch?: typeof fetch; apiKeyOverride?: string } = {}) {
  const key = opts.apiKeyOverride ?? env.BREVO_API_KEY;
  const email: EmailAdapter = key ? new BrevoEmailAdapter({ apiKey: key, senderEmail: env.BREVO_SENDER_EMAIL ?? "no-reply@uniplanr.app", senderName: env.BREVO_SENDER_NAME, fetch: opts.fetch }) : new FakeEmailAdapter();
  if (!key && process.env.NODE_ENV === "production") warnStartup("notifications: BREVO_API_KEY is not set: emails go to the fake mailer and are not delivered");
  const twilio = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_MESSAGING_SERVICE_SID || env.TWILIO_FROM)
    ? new TwilioSmsAdapter({ accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID, from: env.TWILIO_FROM, statusCallbackUrl: env.APP_URL ? `${env.APP_URL.replace(/\/$/, "")}/api/webhooks/twilio` : undefined, fetch: opts.fetch })
    : null;
  const termii = env.TERMII_API_KEY && env.TERMII_SENDER_ID ? new TermiiSmsAdapter({ apiKey: env.TERMII_API_KEY, senderId: env.TERMII_SENDER_ID, channel: env.TERMII_CHANNEL === "dnd" ? "dnd" : "generic", fetch: opts.fetch }) : null;
  if (!twilio && !termii && process.env.NODE_ENV === "production") warnStartup("notifications: no SMS provider keys are set (Twilio or Termii): SMS goes to the fake sender and is not delivered");
  const smsA = new FakeSmsAdapter("fake-a");
  const smsB = new FakeSmsAdapter("fake-b");
  const adapters: Record<string, SmsAdapter> = { "fake-a": smsA, "fake-b": smsB, ...(twilio ? { twilio } : {}), ...(termii ? { termii } : {}) };
  const routes = DEFAULT_SMS_ROUTES.map((r) => ({ ...r, provider: r.country === "NG" && termii ? "termii" : twilio ? "twilio" : r.provider }));
  const router = new SmsRouter(adapters, routes);
  return {
    smsMode: twilio || termii ? ("real" as const) : ("fake" as const),
    smsProviders: { twilio: !!twilio, termii: !!termii },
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
