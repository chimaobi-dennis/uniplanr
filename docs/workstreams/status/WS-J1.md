# WS-J1 status (branch claude/admin-core-72acf6; WS-J admin core)

## Done
- `src/modules/admin`: named permissions + role matrix (`permissions.ts`), central `can()/decide()` (`can.ts`: advisor assigned-only, portal reveal = assigned advisor only, impersonation blocked for owners/self, blocked on billing while impersonating, no self role change), hash-chained append-only audit (`audit.ts`, secrets scrubbed, sensitive reads + denials logged), guards (`guard.ts`: `authorize`, `guardPage`, `requireStaff`, `adminAction`, `adminRoute`; 2FA, session expiry/age, recent-login for provider keys/refunds/roles, reason required for dangerous actions), runtime + in-memory services with synthetic data (users, advisors, billing/providers, comms, AI console, system, dashboard), dependency-free CSV/XLSX/PDF exporters.
- Screens under `src/app/(admin)`: layout/nav, dashboard, users (list, detail tabs, export, segments w/ dry-run, GDPR queue), advisors (list, student workspace, portal reveal), plans+coupons, payments, payment providers, email/SMS console, AI console, system (flags, jobs, settings), audit viewer. Usable at 1024px, no client JS.
- Tests (vitest): RBAC matrix (all permissions x all roles), route-guard scan (fails any `(admin)` page/route/action without a guard — covers WS-J2 files), services (audit chain, 2FA/session, reason, redaction, 100k users < 500ms, GDPR two-person, impersonation, portal reveal, provider keys never returned, refunds, AI test-before-activate/rollback/kill switch).
- Dev sign-in for smoke tests: `ADMIN_DEV_ROLE=owner npm run dev` (only when accounts is fake and not production).

## Integration round (owner priority: functional app)
- Pages now live at `/admin/*` (`src/app/(admin)/admin/<area>`), so they cannot collide with student `/dashboard`.
- `configureAdmin(deps)` (`configure.ts`, exported from the module index; WS-R's container calls it): with `deps.db` it swaps in the persistent audit store (`sql-audit.ts`, raw SQL over the `audit_log` table, hash chain kept, advisory lock for concurrent writers, secrets scrubbed) and DB-backed facts (`advisor_assignment`, `user_role`); with `deps.apis.accounts.getSession` it uses the real session (+`authenticatedAt` via `getAccessSubject`); it finds ports on `apis.<module>.admin` or on the api object itself (`ports.ts`, duck-typed), and returns `{audit, facts, session, ports, missing}` so the composition root can log what is still demo.
- Real `AdminApi` in `real.ts` (`can`, `requirePermission`, `audit.record/list`), so WS-R can wire accounts' `setPermissionChecker/setAuditWriter` (it only does so when admin and accounts are both real).
- Service side effects go to real modules when a port exists, else stay in memory: accounts (invite, roles, force logout, impersonation start/end, GDPR export/delete), billing (plan update, refund, document-slot/plan-time grants, provider keys/settings/test). AI console and billing reads go through async facades (`facades.ts`: `aiConsole(rt)`, `billingReads(rt)`) that map WS-N/WS-L shapes (route id is `<task>@<version>`).
- New screens: audited conversations/documents viewer (`/admin/users/[id]/content`, reason required, read recorded before content is fetched), bulk advisor assignment with dry-run (`/admin/advisors/bulk`).
- `/admin` hides the public site header/footer with a scoped CSS rule in the admin layout (interim, see Asks).
- Tests: `sql-audit.test.ts` and `configure.test.ts` run on PGlite + stubs shaped like the peer signatures. Never touched a real database or network.

## Persistence round (settings repos)
- `config-repos.ts`: SQL repos over schema-v2 tables for AI providers/models/task routes (+ `ai_settings`, spend/health from `ai_usage`) and `payment_provider_config`. Route versions promote/roll back in one transaction. Provider credentials are one JSON blob sealed with AES-256-GCM (`iv|tag|ciphertext`, `key_id` = `master-1`) under `CRYPTO_MASTER_KEY` (or `AdminDeps.secretKey`); write-only, only `set`+`last4` are ever read back; without a key storing credentials is refused.
- `configureAdmin(deps)` is now async: with `deps.db` it creates the repos, hydrates provider state from the DB, and the console save paths (provider keys/settings/test, AI model register/enable, route draft/promote/rollback, kill switch) write through. If `apis.ai.admin`/`apis.billing.admin` exist they take precedence.
- Billing (WS-L) reading the same rows must use the same blob layout, or have us call its vault: tell me if it differs.
- Tests: `config-repos.test.ts` (PGlite, trimmed copies of the tables; restart round trip, no secret in rows/audit).
- Limits: hydration happens at configure time (multi-instance deployments see other instances' changes after restart); a new model starts `disabled`; no seed data (provider rows are created with `upsertProvider`, no UI for that yet); `testModel` on the DB path only audits (golden runs belong to WS-N).

## Not done / unverified
- Peer branches are not merged here: adapters are written against the announced signatures and tested with stubs. Verify against the real builds once the container merges them.
- Needs DB change (WS-A): `audit_log` gets `actor_ref TEXT, prev_hash TEXT, hash TEXT, kind TEXT NOT NULL DEFAULT 'write', ip TEXT` (`SQL_DDL_EXTRA` in `sql-audit.ts`); keep the append-only trigger.
- Needs from peers: WS-L `apis.billing.admin` (BillingAdmin), WS-N `apis.ai.admin` (createAiAdmin), WS-M advisor API on `apis.documents`, WS-K `apis.notifications.admin`, WS-G chat transcript reader (`listConversations`, `getTranscript`). Email console and system flags still read local state (notifications adapter not wired).
- User directory has no accounts API: with a real DB the users list still shows demo data until accounts exposes a listing or WS-A grants a read view.
- `@electric-sql/pglite` is only a transitive dependency; add it as a devDependency.
- Student-shell impersonation banner (WS-C/WS-B) using `Actor.impersonatedBy`.
- Blog/content CMS belongs to WS-J2 (`/content`).

## Blocked
- Nothing.

## Asks
- WS-C: move SiteHeader/SiteFooter into a `(site)` route group (or make them conditional) so `/admin` can have a bare root layout; the CSS hide in the admin layout is a stopgap.
- WS-B: `/login?next=` and `/login?step=2fa` routes (layout redirects there).
