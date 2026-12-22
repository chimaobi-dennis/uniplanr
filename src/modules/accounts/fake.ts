import type { AccountsApi } from "./api";
import { createMemoryContext, SESSION_COOKIE } from "./context";
import { fixtureProfile } from "./fixtures";
import { createMemoryStore } from "./memory-store";
import { allowAllBotCheck, createFakeMailer, createFakeSms } from "./ports";
import { createMemoryRateLimiter } from "./rate-limit";
import { createAccountsService } from "./service";
import { hashToken } from "./tokens";

/**
 * Fake used by other modules' tests: a fully working in-memory accounts service (same code as production,
 * memory repositories, cookie jar in memory). Signed in as `user_1` (student) unless `signedIn: false`.
 */
export function createAccountsFake(opts: { signedIn?: boolean; roles?: Array<"student" | "advisor" | "support" | "content_editor" | "catalog_contributor" | "catalog_manager" | "admin" | "owner"> } = {}): AccountsApi {
  const store = createMemoryStore();
  const ctx = createMemoryContext();
  const svc = createAccountsService({ store, ctx, mailer: createFakeMailer(), sms: createFakeSms(), bot: allowAllBotCheck, limiter: createMemoryRateLimiter() });
  if (opts.signedIn !== false) {
    const token = "fake-session-token";
    const roles = opts.roles ?? ["student"];
    void store.users.save({
      id: "user_1", email: "student@example.test", emailVerifiedAt: "2026-01-01T00:00:00Z", name: "Test Student", passwordHash: null, status: "active", roles,
      twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: "2026-01-01T00:00:00Z",
    });
    void store.sessions.save({
      id: "sess_1", userId: "user_1", tokenHash: hashToken(token), expiresAt: "2099-01-01T00:00:00Z", twoFactorVerified: true, authenticatedAt: "2026-01-01T00:00:00Z",
      impersonatorId: null, revokedAt: null, createdAt: "2026-01-01T00:00:00Z",
    });
    void store.profiles.put("u:user_1", fixtureProfile);
    void ctx.set(SESSION_COOKIE, token, { maxAgeSeconds: 3600 });
  }
  return svc;
}
