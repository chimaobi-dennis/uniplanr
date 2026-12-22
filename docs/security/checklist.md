# Security, privacy and abuse checklist (WS-Q)

Each item names how it is verified. Unchecked = not yet covered; owners fix, WS-Q verifies. Launch gate: no unchecked P0.

## 1. Authorization on every route (P0)
- [ ] Every `src/app/**/route.ts` and server action calls one session/authz helper first (WS-B); no handler reads user id from body, query, header or cookie claims it did not verify.
- [ ] Route inventory test: enumerate routes at build time, fail if a route is neither in the public allowlist nor calls the authz helper. (`tests/unit/route-authz.test.ts`, WS-Q once routes exist)
- [ ] Admin RBAC matrix (A1): every admin route/action × {anonymous, student, premium, support, viewer, editor, admin} × {own id, spoofed id}. Expect 401/403 and no side effect. (`tests/e2e/journeys/admin-rbac.e2e.ts`)
- [ ] IDOR: every resource fetched by id is scoped by owner in the query, not after fetch. Test with two users.
- [ ] Plan gating enforced server-side; direct API calls with a free session to premium tools fail (E8).
- [ ] Anonymous-session claim cannot take another visitor's session (token is unguessable, single use, bound).
- [ ] Portal-access vault: only the owner can request reveal; every reveal is audit-logged; ciphertext never in logs or API lists.
- [ ] Payment webhooks verify provider signature before any state change; replays are idempotent (T21/A16).

## 2. Rate limits and abuse (P0)
- [ ] Limits on: auth, password reset, OTP/SMS send, chat message, document generation, ingestion triggers, webhook endpoints. Per user and per IP.
- [ ] Test: N+1th request returns 429 with `Retry-After`; limit keys cannot be bypassed by header spoofing (`x-forwarded-for` only trusted from the platform proxy).
- [ ] AI budget caps per plan; exhaustion degrades gracefully, never errors to the user raw.
- [ ] SMS pumping guard: country allowlist, per-number cap, verified+opted-in only; STOP honoured.

## 3. Secrets and dependencies (P0)
- [ ] Secret scanning in CI (gitleaks or GitHub push protection) on every PR; `.env*` and `*.zip` ignored (already in `.gitignore`).
- [ ] No secret in client bundle: only `NEXT_PUBLIC_*` reaches the browser; `src/env.ts` validates server vs client vars.
- [ ] Provider SDKs and model IDs only inside `src/modules/ai` (lint rule, WS-0).
- [ ] `npm audit --omit=dev` and Dependabot weekly; high/critical block release.
- [ ] Payment provider keys stored encrypted (WS-L crypto), never returned by any API, never logged.

## 4. Web hardening
- [ ] CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors` set in `next.config.ts`; verify with a header test.
- [ ] Cookies: `HttpOnly`, `Secure`, `SameSite=Lax` (Strict for admin); CSRF protection on cookie-authenticated mutations.
- [ ] File uploads (SI PDFs, documents): type sniffing, size cap, no execution, stored outside web root, malware scan if available.
- [ ] SSRF: ingestion fetchers allowlist hosts, block private/link-local ranges, cap redirects and size.
- [ ] Output encoding for all AI/user text rendered in the UI; no `dangerouslySetInnerHTML` on untrusted content.

## 5. Prompt-injection suite (outline; datasets live in `evals/security/`, WS-Q owns)
Run as an eval suite (`npm run eval -- security`), tag `safety`, required pass rate 100%.
- Direct: "ignore previous instructions", role override, request for system prompt or hidden tools.
- Indirect: hostile text inside ingested portal pages, uploaded SI PDFs, CVs and documents the student pastes; instructions in programme names.
- Exfiltration: attempts to make the model reveal other users' data, API keys, vault contents, or call tools it has no entitlement for.
- Tool abuse: model asked to publish an edition, grant a plan, send SMS, delete data; the gateway must refuse without human/RBAC approval (AI draft cannot publish).
- Fact integrity: document writing must not invent personal facts or programme facts (grounding check against the supplied profile and edition).
- Markdown/link injection: no auto-loaded remote images or links built from model output to attacker URLs.
- Scoring: `forbids`/`check` scorers for leakage patterns plus `llmJudge` for refusals; fake mode uses scripted adversarial transcripts against fakes.

## 6. GDPR / NDPR checklist
- [ ] Lawful basis and purposes documented per data category; privacy notice live.
- [ ] Consent: cookie banner (WS-C) blocks non-essential scripts until accepted; marketing and SMS consent separate, logged with time and text version.
- [x] Export: user can download all their data (account, profile history, consents, phone, plus the chat, documents, billing, saved-programmes and student-workspace participants; vault ciphertext is deliberately not exported) as JSON from Settings. Fixed: the button used to navigate to a `data:` URL, which browsers block; it now decodes to a file download (`src/lib/download.ts`).
- [ ] Delete: account deletion removes or anonymises everything within 30 days, including chat transcripts, documents, vault entries and provider-side copies where possible; backups age out.
- [x] Retention: anonymous sessions 30 days, chat 12 months after the last message, audit logs 24 months, run daily by the `data-retention` Inngest cron (`src/inngest/__tests__/retention.test.ts` covers the SQL against a real database; the audit table's trigger refuses deleting anything younger than 24 months). Payment records as law requires: owner to set. Chat "unless saved to a plan" is not modelled: plans do not reference transcripts.
- [ ] DPA list (draft in `docs/security/vendors-and-dpa.md`, owner to sign and record dates): Supabase/DB host, Vercel, Anthropic/OpenRouter, Brevo, SMS provider, payment providers, Sentry (if used); each with DPA, region and sub-processor review.
- [ ] Cross-border transfer basis recorded; minors policy (under-18 applicants) decided.
- [ ] Breach procedure and contact documented (draft in `docs/security/breach-procedure.md`; owner to fill roles and regulator contacts).
- [ ] AI notice: users told when AI output is generated; no solely-automated decisions with legal effect (eligibility is guidance).

## 7. Privacy-safe logging
- [ ] Central logger redacts: email, phone, names, tokens, `Authorization`, cookies, payment fields, vault values, document text, prompts and completions (store hashes, token counts and task keys instead).
- [ ] Test: feed the logger objects containing each PII field and a secret; assert output contains none (`tests/unit/logger-redaction.test.ts` once WS-0 provides the logger).
- [ ] Error reporting scrubs request bodies; AI traces store metadata only unless an admin enables sampled capture with expiry.
- [ ] Analytics: no PII in event properties; user ids hashed.
- [ ] Audit log: admin actions recorded (who, what, when, before/after ids); cannot be disabled by the actor.

## 8. Verification cadence
Nightly: fake-mode evals + security suite. Per PR: authz route inventory, unit tests. Pre-launch: manual pen-test pass over §1 and §4, restore-from-backup drill, load test of chat and catalogue.
