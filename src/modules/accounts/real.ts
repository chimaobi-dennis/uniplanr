import { globalSingleton } from "../_shared/singleton";
import type { AccountsApi } from "./api";
import { createNextContext } from "./next-context";
import type { PrismaClient } from "@/generated/prisma/client";
import { createMemoryStore } from "./memory-store";
import { createSavedProgrammesParticipant, createStudentStateParticipant } from "./prisma-participants";
import { createPrismaStore } from "./prisma-store";
import { createAesSecretBox, noSecretBox } from "./secret-box";
import { allowAllBotCheck, createFakeMailer, createFakeSms, createTurnstileBotCheck } from "./ports";
import { sharedLimiter, type RateLimiter } from "./rate-limit";
import { createAccountsService, createRegistry } from "./service";
import type { AccountsStore } from "./store";
import type { Mailer, SmsSender } from "./types";

// TODO(WS-A merge): replace with createPrismaStore() against app_user/session/verification_token/guest_session/consent_log/phone_number/user_role.
// TODO(WS-K merge): replace the mailer/sms with notifications adapters (templates: verify_email, password_reset, invite, magic_link, email_change, account_exists, account_deleted).
// In-memory state lives behind globalSingleton: Next dev can load this module once per bundle (see _shared/singleton.ts).
type Shared = { store?: AccountsStore; clock?: () => Date; limiter: RateLimiter; registry: ReturnType<typeof createRegistry>; mailers: { mailer: Mailer; sms: SmsSender } };
const shared = (): Shared =>
  globalSingleton<Shared>("accounts.shared", () => ({ limiter: sharedLimiter(), registry: createRegistry(), mailers: { mailer: createFakeMailer(), sms: createFakeSms() } }));
export const realStore = (): AccountsStore => (shared().store ??= createMemoryStore());
export const getMailers = (): Shared["mailers"] => shared().mailers;

/** What the composition root passes (structural subset of ModuleDeps in src/server/ports.ts). */
export interface ConfigureAccountsDeps {
  db: unknown | null;
  mailer: { send(msg: { to: string; template: string; data: Record<string, string> }): Promise<void> };
  sms: { send(to: string, text: string): Promise<void> };
  now?: () => Date;
}

/**
 * Called by the composition container for MODULE_ACCOUNTS=real. With a database it swaps the in-memory repositories for Prisma ones
 * (schema `uniplanr`), the transactional mailer/SMS for the real adapters, and registers the saved-programmes participant.
 * Without a database (memory mode) it only takes the injected mailer/SMS/clock.
 */
export function configureAccounts(deps: ConfigureAccountsDeps): void {
  const sh = shared();
  // E2E (WS-Z): keep the in-memory outbox mailer so /api/e2e/outbox can read verification and reset links.
  const keepOutbox = ["1", "true"].includes(process.env.E2E_AUTH ?? "") && process.env.NODE_ENV !== "production" && Array.isArray((sh.mailers.mailer as { outbox?: unknown }).outbox);
  if (!keepOutbox) sh.mailers = { mailer: deps.mailer as Mailer, sms: deps.sms };
  if (deps.now) sh.clock = deps.now;
  if (deps.db) {
    const db = deps.db as PrismaClient;
    const key = process.env.CRYPTO_MASTER_KEY;
    sh.store = createPrismaStore(db, { secretBox: key ? createAesSecretBox(key) : noSecretBox });
    sh.registry.participants = sh.registry.participants.filter((p) => p.name !== "saved_programmes" && p.name !== "student_workspace");
    sh.registry.participants.push(createSavedProgrammesParticipant(db), createStudentStateParticipant(db));
  }
}

export function createAccountsReal(): AccountsApi {
  const { limiter, registry, mailers, clock } = shared();
  // Resolved on every access: this instance is cached per process and may be created before configureAccounts() swaps the in-memory store for the Prisma one.
  const store = new Proxy({} as AccountsStore, { get: (_t, k) => (realStore() as unknown as Record<PropertyKey, unknown>)[k] });
  const secret = process.env.TURNSTILE_SECRET_KEY;
  // Per-request: cookies come from the current Next request.
  return createAccountsService({ store, ctx: createNextContext(), ...mailers, bot: secret ? createTurnstileBotCheck(secret) : allowAllBotCheck, limiter, registry, ...(clock ? { clock } : {}) });
}
