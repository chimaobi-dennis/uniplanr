# WS-J1 status (branch claude/admin-core-72acf6; WS-J admin core)

## Done
- `src/modules/admin`: named permissions + role matrix (`permissions.ts`), central `can()/decide()` (`can.ts`: advisor assigned-only, portal reveal = assigned advisor only, impersonation blocked for owners/self, blocked on billing while impersonating, no self role change), hash-chained append-only audit (`audit.ts`, secrets scrubbed, sensitive reads + denials logged), guards (`guard.ts`: `authorize`, `guardPage`, `requireStaff`, `adminAction`, `adminRoute`; 2FA, session expiry/age, recent-login for provider keys/refunds/roles, reason required for dangerous actions), runtime + in-memory services with synthetic data (users, advisors, billing/providers, comms, AI console, system, dashboard), dependency-free CSV/XLSX/PDF exporters.
- Screens under `src/app/(admin)`: layout/nav, dashboard, users (list, detail tabs, export, segments w/ dry-run, GDPR queue), advisors (list, student workspace, portal reveal), plans+coupons, payments, payment providers, email/SMS console, AI console, system (flags, jobs, settings), audit viewer. Usable at 1024px, no client JS.
- Tests (vitest): RBAC matrix (all permissions x all roles), route-guard scan (fails any `(admin)` page/route/action without a guard — covers WS-J2 files), services (audit chain, 2FA/session, reason, redaction, 100k users < 500ms, GDPR two-person, impersonation, portal reveal, provider keys never returned, refunds, AI test-before-activate/rollback/kill switch).
- Dev sign-in for smoke tests: `ADMIN_DEV_ROLE=owner npm run dev` (only when accounts is fake and not production).

## Next (integration)
- Adapters from ports to real modules: WS-B (`setPermissionChecker(can)`, `setAuditWriter(audit.record)`, start/endImpersonation, invites, force logout, session `authenticatedAt`), WS-L (plans, providers, vault crypto, refunds), WS-K (templates/rules/queue/dailyStats), WS-N (`createAiAdmin`; routes/models/spend), WS-M (document slots), WS-A (Prisma audit store implementing `AuditStore`).
- Persistent `AuditStore` (insert-only DB role, no UPDATE/DELETE grants).
- Student-shell impersonation banner (WS-C/WS-B) using `Actor.impersonatedBy`.
- Blog/content CMS belongs to WS-J2 (`/content`).

## Blocked
- Nothing.

## Asks
- WS-0: add `docs` note that `(admin)/_ui/**` is WS-J1-owned shared UI; export the 4 new admin names from contracts only if needed (none now).
- WS-C: root `src/app/layout.tsx` wraps every route in SiteHeader/SiteFooter; the `(admin)` group needs a bare root layout (route-group root layouts) or WS-C to make header/footer conditional.
- WS-B: Session.authenticatedAt; `/login?next=` and `/login?step=2fa` routes (layout redirects there).
