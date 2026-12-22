# WS-F status (guides + knowledge)
Branch `claude/guides-knowledge-839b5f`. Merged `ws-0/foundations` (contracts) and `claude/test-harness-074e4c` (eval harness) into it.

## Done
- `src/modules/guides`: resolver (scope inherit/override/hide/add, conditions, gating, accepted-offer unlock, dependencies + cycle check, due dates with IANA zones incl. DST), guide ops (create, completeStep with form -> profile/event, ranking + lock after round deadline, portal limit, decision/accept offer, scholarship sub-plans from requirements, reresolve add/update open only, impact, previewTrack, publishVersion), reminder feed (`listDeadlines`, `listEventDates`, `diffDeadlines`), AI schemas/prompt builders for `steps.generate`/`steps.improve`.
- `src/modules/knowledge`: store, BM25 search, stale detection, legacy `ChatbotKnowledge` importer, seed loader.
- Data: `content/step-templates/*.json` (4 tracks, 21 templates), `content/knowledge/sweden-process.json` (12 entries, all `draft` + `unverified`; no fee/date numbers).
- Tests: 33 unit tests; `npm run eval -- guides` 9/9 (plan generation + retrieval).

## Real persistence (added after the migration plan)
- `configureGuides(deps)` / `configureKnowledge(deps)` (exported from each `index.ts`) build the real modules; Prisma client from `deps.db` is wrapped as a SQL port (`$queryRawUnsafe`), memory repos when `deps.db` is null; state on `globalThis`. `MODULE_GUIDES=real` / `MODULE_KNOWLEDGE=real` then serve it.
- Tables used: track, step_template, step_template_version, guide, guide_programme, guide_scholarship, guide_step, guide_event, knowledge_entry, knowledge_entry_version (read: student_profile, app_user). Deterministic UUIDs (`uuidFor`) for rows derived from keys. First use auto-seeds 4 tracks / 21 templates and 12 draft knowledge entries when empty (idempotent; `autoSeed:false` to disable).
- Tested on PGlite with the real migrations (`real.pglite.test.ts` in both modules); NOT run against Supabase. Prisma raw-parameter typing (int8 vs int4, text[]) is the one thing only a live smoke test can confirm.
- `guide_step.answers` carries a reserved `__meta` key (instance key, dependencies, withdrawn flag) because the table has no such columns; WS-A may add them later.
- Seeded content depends on `content/reference/fee-status.json` (EU/EEA/CH list used to derive `profile.tuitionCategory` / `requiresResidencePermit`): marked unverified, owner must confirm.
- GuidesApi gained `markDocumentReady`, `recordOutcome`, `acceptOffer`, `setRanking`, `addProgramme`; real API also has `listDeadlinesBetween(from,to)` (for WS-R's deadline scan). Portal programme limit is `undefined` until verified (`configureGuides(deps, {portalMaxProgrammes})`).

## Next
- Live Supabase smoke test of the SQL repos (owner/WS-Z).
- Owner review + verification of knowledge entries (needs `lastVerified` before publish); verify portal limit and fee rules.

## Blocked
- none

## Asks
- WS-0: `programmePicker.maxProgrammes` should be optional (comes from destination config); seed loader injects a default meanwhile. Add `hasAcceptedOffer`/`profile.requiresResidencePermit` to the documented fact keys.
- WS-0: `StepType` lacks a `decision` value (I use `admission`).
- WS-J: register `steps.generate`/`steps.improve` using schemas in `src/modules/guides` (ai.ts).
- WS-A: engine uses instance keys `stepKey@editionId`; map to `GuideStep` accordingly.
