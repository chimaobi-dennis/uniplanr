import type { AccountsApi } from "./api";
import { createNextContext } from "./next-context";
import { createMemoryStore } from "./memory-store";
import { allowAllBotCheck, createFakeMailer, createFakeSms, createTurnstileBotCheck } from "./ports";
import { createMemoryRateLimiter } from "./rate-limit";
import { createAccountsService, createRegistry } from "./service";
import type { AccountsStore } from "./store";
import type { Mailer, SmsSender } from "./types";

// TODO(WS-A merge): replace with createPrismaStore() against app_user/session/verification_token/guest_session/consent_log/phone_number/user_role.
// TODO(WS-K merge): replace the mailer/sms with notifications adapters (templates: verify_email, password_reset, invite, magic_link, email_change, account_exists, account_deleted).
// Next 16 dev/Turbopack can load this module once per bundle (route handlers vs server actions/pages), so module-level
// state would be duplicated. Everything the fakes keep in memory lives on globalThis instead.
type Shared = { store?: AccountsStore; limiter: ReturnType<typeof createMemoryRateLimiter>; registry: ReturnType<typeof createRegistry>; mailers: { mailer: Mailer; sms: SmsSender } };
const G = globalThis as { __uniplanrAccounts?: Shared };
const shared = (): Shared =>
  (G.__uniplanrAccounts ??= { limiter: createMemoryRateLimiter(), registry: createRegistry(), mailers: { mailer: createFakeMailer(), sms: createFakeSms() } });
export const realStore = (): AccountsStore => (shared().store ??= createMemoryStore());
export const getMailers = (): Shared["mailers"] => shared().mailers;

export function createAccountsReal(): AccountsApi {
  const { limiter, registry, mailers } = shared();
  const store = realStore();
  const secret = process.env.TURNSTILE_SECRET_KEY;
  // Per-request: cookies come from the current Next request.
  return createAccountsService({ store, ctx: createNextContext(), ...mailers, bot: secret ? createTurnstileBotCheck(secret) : allowAllBotCheck, limiter, registry });
}
