# WS-D status (ingestion)

## Done (branch claude/ingestion-5b0b6b; merged ws-0/foundations, schema-v2, ai-gateway, composition-bb5e4f locally)
- Pure pipeline (`pipeline` export): portal listing parser (legacy fixtures), portal URLs + link health, SI table parser, matching, diff/anomalies, roll-forward + cost preview/cap, extraction via injected `AiRun`, validation, scholarship requirements, in-memory review queue.
- `service.ts` `createIngestionService({store, catalog, aiRun, now})` implements `IngestionApi` + `listJobs`, `prepareNextIntake`, `matchListing`, `parseSiPdf`, `matchSiRows`, `extractPage`, `applyItem`, `publishReviewed`. `approve()` never publishes or writes; `applyItem` writes approved facts as an `in_review` draft through `catalog.upsertEdition`; `publishReviewed` refuses while items are pending and publishes only via `catalog.publishEdition` (which emits `edition.published`). Cost cap: `startIngestion`/`prepareNextIntake` throw `BUDGET_EXCEEDED`.
- `contract-adapter.ts`: ExtractedFacts -> contract deadlines/tuition/requirements (incl. lateApplication, applicationFee in minor units), validated against `ProgramEditionSchema` in tests.
- `store.ts`: `IngestionStore`, `InMemoryStore`, `PrismaStore` (IngestionJob + IngestionReviewItem; contract kind/subject/diffs kept losslessly in `proposed.__item`; reject reason in `decision_note`; contract job status in `stats`).
- `ai-adapter.ts` `makeAiRun(deps.aiRun, budget)`: sums gateway usage against a per-run cap (`RunBudgetExceeded`), maps NO_ROUTE/AI_DISABLED/NO_AVAILABLE_MODEL/NO_HANDLER to `AiNotConfigured`; `extractPage` then returns `ai_not_configured` (UI shows it, nothing breaks).
- `prompts.ts`: handlers + versioned prompts for the six task keys; `configure.ts` `configureIngestion(deps: ModuleDeps)` registers them via `ai.registerHandler`, picks Prisma store when `deps.db`, uses `deps.apis.catalog` as the port; `real.ts` returns the configured service; both exported from `index.ts`.
- Tests: 53 unit tests (Prisma store tested against a hand-written fake client, no live DB); evals/ingestion 34/34; eslint clean; tsc clean for ingestion paths.

## Not done / caveats
- Not tested on PGlite (the fake Prisma client covers mapping, not SQL): add a PGlite test once WS-A ships a migration SQL helper.
- ProgramSource rows (content hash per edition) are not persisted yet; hash lives in review item `proposed.contentHash`/`evidence`. Needs an `editionId` on the draft; add after catalog draft creation lands.
- Real fetch (headless crawl) and Inngest ingestion functions use the service; WS-R's jobs.ts calls through ports.
- Integration issue (not mine): merging WS-N's `src/modules/ai/index.ts` removed the `AiApi` type export that `src/server/ports.ts` imports; WS-0/WS-R must reconcile. I avoid it by typing from `ModuleDeps["aiRun"]`.
- Contract `ExtractedProgram` (contracts/ingestion.ts) is not produced; my `ExtractedFacts` is the internal shape and `ReviewItem.proposed` carries it.

## Asks
- WS-J2: confirm `CatalogPort` = getEdition(id)->{edition}, upsertEdition(edition, actorId), publishEdition(id, actorId).
- WS-R: call `configureIngestion(deps)` (exported from the ingestion index) in MODULE_ORDER after catalog and ai.
