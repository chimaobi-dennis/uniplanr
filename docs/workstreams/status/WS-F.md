# WS-F status (guides + knowledge)
Branch `claude/guides-knowledge-839b5f`. Merged `ws-0/foundations` (contracts) and `claude/test-harness-074e4c` (eval harness) into it.

## Done
- `src/modules/guides`: resolver (scope inherit/override/hide/add, conditions, gating, accepted-offer unlock, dependencies + cycle check, due dates with IANA zones incl. DST), guide ops (create, completeStep with form -> profile/event, ranking + lock after round deadline, portal limit, decision/accept offer, scholarship sub-plans from requirements, reresolve add/update open only, impact, previewTrack, publishVersion), reminder feed (`listDeadlines`, `listEventDates`, `diffDeadlines`), AI schemas/prompt builders for `steps.generate`/`steps.improve`.
- `src/modules/knowledge`: store, BM25 search, stale detection, legacy `ChatbotKnowledge` importer, seed loader.
- Data: `content/step-templates/*.json` (4 tracks, 21 templates), `content/knowledge/sweden-process.json` (12 entries, all `draft` + `unverified`; no fee/date numbers).
- Tests: 33 unit tests; `npm run eval -- guides` 9/9 (plan generation + retrieval).

## Next
- Adapter from engine Guide/GuideStep to contract `Guide`/`Step` and repositories on Prisma (after WS-A merge).
- Owner review + verification of knowledge entries (needs `lastVerified` before publish); verify portal limit and fee rules.

## Blocked
- none

## Asks
- WS-0: `programmePicker.maxProgrammes` should be optional (comes from destination config); seed loader injects a default meanwhile. Add `hasAcceptedOffer`/`profile.requiresResidencePermit` to the documented fact keys.
- WS-0: `StepType` lacks a `decision` value (I use `admission`).
- WS-J: register `steps.generate`/`steps.improve` using schemas in `src/modules/guides` (ai.ts).
- WS-A: engine uses instance keys `stepKey@editionId`; map to `GuideStep` accordingly.
