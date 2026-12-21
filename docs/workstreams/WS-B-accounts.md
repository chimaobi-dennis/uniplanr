# WS-B Accounts, auth and privacy

**Mission:** frictionless entry (anonymous first) with safe, GDPR-ready accounts.

**Owns:** `src/modules/accounts/**`, `src/app/(auth)/**`, `src/proxy.ts` auth gating (see Next docs for the current proxy convention).

**Provides:** `getSession()`, `requireUser()`, `requireRole()`, `startAnonymousSession()`, `claimSession(anonId, userId)`, consent log, `exportUserData()`, `deleteUser()`.

**Deliverables:** Auth.js with email+password (verify legacy `$2y$` bcrypt hashes with `bcryptjs`), Google, optional magic link; email verification; password reset; **RBAC** (roles `student | advisor | support | content_editor | catalog_manager | admin | owner` mapped to named permissions; ADMIN_PLAN §4), invite links instead of emailed passwords, admin 2FA and shorter admin sessions, impersonation sessions (logged, time-boxed); anonymous session cookie that holds a conversation/profile and is **claimed** on signup/login without data loss; consent capture; data export (JSON) and account deletion (cascading, audit-logged); **phone number capture and verification by one-time code** (needed for SMS; optional, never required for the free admission plan), explicit SMS consent record, opt-out; rate limiting on auth endpoints; 2FA for admin.

**Legacy parity (S9, S10, S18, S19):** `claimSession` also merges the guest's saved programmes; bot protection (Turnstile/reCAPTCHA) on register/login; password min 8; re-verify and current password on email change; photo 2 MB; dial-code picker; one active profile per student with version history.

**Targets:** T6 (claim survives device change via login); legacy user logs in with the old password; authorization always from session, never from URL ids; unit + e2e tests for signup/claim/reset/delete.

**Out of scope:** profile content (WS-E/G), billing.
