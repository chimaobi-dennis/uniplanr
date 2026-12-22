# WS-S status (end-to-end QA), branch claude/e2e-3f4d3b

## Done
- Merged claude/test-harness-074e4c and claude/accounts-83573c. Ran the suite for real (chromium installed): default run 134 passed, 58 skipped (known issues), 0 failed, mobile + desktop. Strict run (known issues enabled) lists 14 real defects, all reported to owners; see docs/QA.md.
- Specs: public, layout, a11y, chat, auth, claim, student, portal, admin (RBAC x 7 roles, providers, AI console, plans, audit), consent, journeys (legacy login real; gating/checkout/reminders as contract stubs).
- Tests were run on a throwaway local branch (wip/e2e-integrated) that merges chat, catalogue, student, admin-core, notifications, matching, guides, design-system and carries scratch-only patches (admin /admin rewrite, globalThis module cache). Not pushed; only tests, config, docs are on this branch.

## Next
- When integration/m0 has the modules: merge it, `npm run e2e:strict`, drop `knownIssue` lines that pass.
- Un-fixme once hooks exist: seed-profile, set-plan, spend, notifications outbox, WS-J2 screens, checkout.

## Blocked
- documents (WS-M), billing (WS-L), ai (WS-N), ingestion, schema branches do not merge cleanly with the others (lockfile, src/modules/chat/api.ts, billing/ai index conflicts): integrator's job.

## Asks
See docs/QA.md "Known issues" and "Blocked on missing hooks".
