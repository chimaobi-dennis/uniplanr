import type { BotCheck, Mailer, SmsSender } from "./types";

export function createFakeMailer(): Mailer & { outbox: Parameters<Mailer["send"]>[0][] } {
  const outbox: Parameters<Mailer["send"]>[0][] = [];
  return { outbox, async send(m) { outbox.push(m); } };
}
export function createFakeSms(): SmsSender & { sent: { to: string; text: string }[] } {
  const sent: { to: string; text: string }[] = [];
  return { sent, async send(to, text) { sent.push({ to, text }); } };
}
export const allowAllBotCheck: BotCheck = { async verify() { return true; } };
/** Test double: only the token "human" passes. */
export const strictFakeBotCheck: BotCheck = { async verify(t) { return t === "human"; } };

/** Cloudflare Turnstile server-side verification. Not exercised in tests (no network). */
export function createTurnstileBotCheck(secret: string, fetchImpl: typeof fetch = fetch): BotCheck {
  return {
    async verify(token, ip) {
      if (!token) return false;
      const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
      const res = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
      const json = (await res.json()) as { success?: boolean };
      return json.success === true;
    },
  };
}
