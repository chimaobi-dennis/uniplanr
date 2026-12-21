# WS-D status (ingestion)

## Done (branch claude/ingestion-5b0b6b)
- `src/modules/ingestion/pipeline.ts` (re-exported as `pipeline` from index.ts): portal listing parser (legacy `searchresultcard`, fixtures in `fixtures/`), portal URL generator + link-health checker, SI table parser (AI fallback injected), edition matching (code/code-history/identity -> same|different|unsure + evidence, optional injected `ingest.match`), diff + anomaly flags, expected-change rule, clone-to-draft, roll-forward, cost preview + budget cap, extraction orchestration via injected `ai.run` (quotes enforced, escalation, hash skip, validation), scholarship requirements extraction, SI row matching, in-memory repository, review queue (accept/edit/reject/bulk/publish -> `edition.published`, never auto).
- `evals/ingestion`: 34 golden cases (20 matching, 14 anomaly), `npm run eval -- ingestion` 100%.
- Tests: 38 unit tests in `src/modules/ingestion/__tests__`; lint clean.
- Dependency added: `node-html-parser` (separate commit).

## Next
- Align local `types.ts` to `src/contracts/ingestion` (WS-0 fa2e28b merged); contract names differ (AnomalyFlag, ReviewItem kinds, ExtractedProgram shape). Adapter layer, not rewrite.
- Wire `IngestionApi` real impl (startIngestion/listReviewItems/approve...) on the review queue; Prisma repository once WS-A lands.
- Real fetchers (headless crawl, robots spike) behind `LinkChecker`/fetch interfaces; Inngest functions.
- Prompts for ingest.* tasks (versioned) in `src/modules/ingestion/prompts/`.

## Blocked
- none

## Asks
- WS-N: register task keys ingest.extract/escalate/match/summarize_diff, scholarship.extract, scholarship.extract_requirements (I/O Zod in extraction.ts: ExtractOutput, EscalateOutput, ScholarshipRequirements).
- WS-0: contract gaps: Deadline instant+IANA tz per round; field status `needs_verification`; ReviewItem proposed field map; AnomalyFlag `deadline_earlier` == my `earlier_deadline`.
