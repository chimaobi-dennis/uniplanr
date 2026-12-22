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

## Real database (schema v2, `uniplanr`)
- `prisma-store.ts`: `createPrismaStore(db, {secretBox})` implements `AccountsStore` on app_user, user_role/role, session, verification_token, guest_session (incl. guest profile in `guest_session.profile`), phone_number, consent_log, student_profile (one active row, history kept), audit_log. Ids are UUIDs everywhere. Memory store stays for tests/fakes.
- `configureAccounts(deps)` (exported from the module index, structural subset of `ModuleDeps`): with `deps.db` it swaps in the Prisma store, injects `deps.mailer`/`deps.sms`/`deps.now`, registers the saved-programmes participant (`prisma-participants.ts`). Without a db it only takes mailer/SMS/clock.
- TOTP seeds are AES-256-GCM encrypted (`secret-box.ts`, AAD `totp:<userId>`), key from `CRYPTO_MASTER_KEY` (base64, 32 bytes). **Without that env var staff cannot enable 2FA** (fails closed), so it must be set in production. TODO: switch to `src/lib/crypto` (WS-L) when merged.
- Tests: `prisma-store.test.ts` runs the service on PGlite with all migrations applied (register/login/legacy hash/claim/profile versions/2FA encryption/phone/consent/delete cascade/saved programmes). Never touches Supabase.
- Needed migrations: `20261222000200_guest_profile_session_auth` (guest profile, session.authenticated_at) and `20261222000400_gdpr_delete_with_append_only` (consent_log anonymising update) must be applied to Supabase.
- Caveats: `payment_order.user_id` is ON DELETE RESTRICT, so `deleteUser` fails for a user with orders until billing's participant leaves no order pointing at the user row (WS-L/WS-A to settle: nullable FK or tombstone user). Rate limiter and e2e outbox stay in memory (per instance). Legacy users imported without `user_role` rows log in with `roles: []` (the ETL should insert a `student` role).

## Owner seeding (production bootstrap)
- `seedOwner(store, {email, password, name?, resetPassword?})` (exported from `@/modules/accounts`): idempotent; creates the owner (roles `student`+`owner`, email verified) or promotes an existing account without touching its password unless `resetPassword`.
- CLI, credentials from env at run time, never written to disk: `OWNER_EMAIL=... OWNER_PASSWORD=... DATABASE_URL=... CRYPTO_MASTER_KEY=... npx tsx src/modules/accounts/cli/seed-owner.ts` (optional `OWNER_NAME`, `OWNER_RESET_PASSWORD=1`).
- First login at `/login` returns `two_factor_setup_required` (staff roles need 2FA) and walks the owner through the authenticator setup at `/2fa`; `CRYPTO_MASTER_KEY` must be set. Students sign up at `/register` as before.
- Tested on PGlite (`owner.test.ts`).
