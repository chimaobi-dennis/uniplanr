# WS-B accounts: status

Branch `claude/accounts-83573c` (merged `ws-0/foundations`). Owned: `src/modules/accounts/**`, `src/app/(auth)/**`, `src/proxy.ts`.

## Done
- Service (`service.ts`) behind `AccountsApi` (`api.ts`), memory repositories (`memory-store.ts`), cookie `RequestContext` (memory + Next).
- Email+password (bcryptjs, legacy `$2y$` verified and upgraded to `$2b$`), min 8, register/verify/reset/magic link, email change (current password + re-verify), OAuth entry `loginWithOAuth`, bot-check port (Turnstile adapter), rate limiting (login/register/reset/phone/2FA).
- Guest session + `claimSession` (auto on register/login/magic/2FA): profile versions merged, other data via `DataParticipant`; idempotent; owner-only.
- RBAC role→permission map (default; WS-J1's `can()` can replace it via `setPermissionChecker`), staff 2FA (TOTP, RFC 6238 tested), 2-hour staff sessions, invites, `setUserRoles` guards, impersonation (reason, ≤30 min, audited, staff not impersonable, restricted actions), force logout.
- Consent log, phone capture + one-time code (dial codes, E.164), SMS opt-in/out, export JSON, cascading delete (audit without PII).
- Pages `(auth)`: login, register, forgot/reset password, verify, 2fa, magic, invite; `proxy.ts` optimistic gate + headers; e2e cookie `uniplanr-e2e-session` (E2E_AUTH=1|true, never in production).
- 30 accounts tests (`service.test.ts`, `safe-next.test.ts`); typecheck, lint, test and build pass.

## Next (needs peers)
- Prisma repos once WS-A merges (adds session.two_factor_verified, verification_token.payload: done on their branch); lower-case emails.
- Auth.js: Google OAuth callback should call `loginWithOAuth`; not wired (no provider credentials, offline). Own DB sessions are used instead of Auth.js sessions.
- Real mailer/SMS from WS-K; encrypt TOTP secret via WS-L crypto.
- Open: profile photo upload (2 MB limit). Needs a file-storage port that no module provides yet; WS-I confirmed they have not built it.

## Blocked
- none.

## Asks
- WS-0: `env.ts` already has APP_URL/TURNSTILE/E2E_AUTH (thanks). Add `NEXT_PUBLIC_TURNSTILE_SITE_KEY` read is via process.env in pages.
- WS-J1: call `getAccounts().setPermissionChecker(can)` and `setAuditWriter(audit.record)` at start-up.
- WS-G/L/M: `getAccounts().registerParticipant({name, claim, export, delete})`.
- Dependency added: `bcryptjs` (commit 169cca0).

## Integration asks (bootstrap)
- Nobody owns app start-up wiring. The integrator (WS-0) should add one bootstrap file that calls, once: `getAccounts().setPermissionChecker(can)`, `setAuditWriter(audit.record)`, and `registerParticipant(...)` for chat (WS-G), billing (`createBillingParticipant`, WS-L), documents (WS-M), saved programmes (WS-H/I).
- E2E routes (E2E_AUTH only, 404 otherwise): `GET|DELETE /api/e2e/outbox`, `POST /api/e2e/seed-user` {email, password? | legacyHash?, roles?, name?, verified?, twoFactorSecret?}.

## Proposed bootstrap shape (for WS-0, `src/modules/_shared/bootstrap.ts`)
```ts
// called once from the first server entry (e.g. a lazy `ensureBootstrapped()` in getAccounts() consumers' layouts)
const accounts = getAccounts();
accounts.setPermissionChecker((actor, perm) => can(actor, perm));      // WS-J1, "@/modules/admin"
accounts.setAuditWriter((e) => getAdminRuntime().audit.record(e));     // WS-J1
accounts.registerParticipant(createChatParticipant());                  // WS-G
accounts.registerParticipant(createBillingParticipant({ orders, vault })); // WS-L
accounts.registerParticipant(createDocumentsParticipant());             // WS-M
```
Registration is idempotent by name; hooks are stored in a registry shared by all request-scoped instances.
