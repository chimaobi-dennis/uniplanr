# WS-I status (student workspace + portal hand-off)

Branch `claude/student-4794d5` (merged ws-0/foundations, WS-C ui kit, WS-B accounts). Nothing pushed.

## Done
- Pure, unit-tested logic in `src/app/(student)/_lib` (plan/progress/next actions/deadlines in both zones, track locks (admission never gated), decisions + ranking lock, action registry, form validation + writes to profile/events, settings (SMS gating), usage meters + upgrade prompts, profile impact, portal-sharing consent) and `src/app/go/_lib` (hand-off decision, checklist, redirect allow-list).
- Pages: /dashboard, /plan, /plan/[id] (tracks, timeline), steps/[stepId] (block renderer + action registry, optimistic completion, forms), decisions (results, accept offer, ranking + lock), portal checklist, scholarships/[editionId], /advisor (+unread badge), /inbox, /profile (matches-changed), /saved, /settings (reminders matrix, quiet hours, phone, export/delete), /settings/portal-access, /activity, /chats (+ transcript download), /go/portal/[editionId] (+ /out logs click, redirects).
- `next build` compiles, type-checks and prerenders all routes; the final step fails only on the Next CLI security-version notice (environment-wide, not ours).

## Next
- Switch step renderer/shell to WS-C `StepCard`/`StudentShell` once they are committed (not on their branch yet).
- Playwright e2e (chat → account → plan → done → reminder pref) with WS-Q once fakes are wired to real session.

## Blocked / assumptions
- No module API yet for items below, so they live in `_lib/store.ts` (in-memory, per process).

## Asks
- WS-0/WS-F guides: `recordOutcome`, `acceptOffer`, `setRanking`, selection-lock on `GuidesApi` (now overlaid in store).
- WS-0/WS-H catalog: `getScholarshipEdition(s)` read API (fixture in `_lib/scholarship-source.ts`); hand-off click log + confirmations.
- WS-0/WS-K: per-reminder-type channel matrix in `NotificationPreferences` (contract has only global flags); student events (visa appointment) store.
- WS-L: expose `PortalVault` through a service (`store/delete/status/history`); UI port is `_lib/portal-access.ts`. Advisor thread + activity log need an owner (WS-B/J1).
- WS-M: confirm `/documents/new?type&targetType&targetId[&prompt]` deep link.
- Root: `vitest.config.ts` (WS-C) and `vitest.config.mts` (WS-0) both exist.

## Update: real modules via the composition container
- All module access goes through `apis()` (`_lib/apis.ts`) = `getContainer().apis` (WS-R); `configureStudent(deps)` (`_lib/configure.ts`) runs once and picks the persistence port.
- Persistence port `StudentPort` (`_lib/store.ts`): in-memory fake (`memory-store.ts`, behind `globalSingleton`) for tests/memory mode; Prisma port (`prisma-store.ts`, structural `StudentDb`, no generated-client import) when `deps.db` is set:
  portal clicks → `portal_click`; "I added it" → `guide_programme.added_to_portal_at`; ranking/outcome/accept → `guide_programme`; saved → `saved_program`; visa/other events → `guide_event`; advisor thread → `thread`/`thread_message` (unread via `read_by_student_at`).
- Scholarship detail uses `catalog.getScholarshipEdition`; plan document checklist shows status badges from `documents.checklist` and links to `documentHref`/`documentStartHref`; usage meters from billing entitlements.
- Tests: 41 (fake db delegates for the Prisma port; **no PGlite test yet** and no live DB used).

## Still not persisted (no owning table) — Asks to WS-A
- Activity timeline ("who changed what"; `audit_log` is admin-owned, append-only), portal-share metadata/history (needs `portal_access` via WS-L vault), per-reminder channel matrix (`notification_preference` has no per-type column), 'selection locked' on guide is read-only here (`guide.selection_locked_at`).
- Guides API should expose `recordOutcome/acceptOffer/setRanking`; today the student port writes `guide_programme` directly in Prisma mode.
