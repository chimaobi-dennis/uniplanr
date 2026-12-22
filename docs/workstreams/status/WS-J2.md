# WS-J2 status (branch claude/admin-catalogue-7d4526)

## Done
- All screens under `src/app/(admin)/admin/{catalog,ingestion,scholarships,steps,knowledge,universities,content}`; every page calls `guardPage`, every server action `adminAction`, exports use `adminRoute` (J1 guards); every write is audited with before/after and reason.
- Catalogue: universities CRUD + merge + files; programmes + editions with typed requirements editor (source, quote, verified date per field), lifecycle, code history, duplicate merge, bulk status, CSV/JSON import (dry run first, applies drafts only), CSV/JSON export, staleness board, admission periods + portal link templates + link-health re-check.
- Maker-checker: contributor saves/submits (`catalog.submit`); manager approves (`catalog.publish`); the submitter cannot approve own work (owner excepted).
- Ingestion: dashboard, start run with cost preview/cap, manual paste fallback, review queue, side-by-side item view (diff, source quotes, editable values), bulk-accept for expected-only rows (any anomaly blocks). Approve never publishes.
- Roll-forward wizard: clone drafts (time-sensitive fields flagged), cost preview and cap, links to review queue.
- Scholarships: manual create/edit with requirements editor, publish gate (problems list), SI cycle wizard (match/queue/diff/publish links), bulk link, dedupe, expiry badge.
- Step builder: tracks list, template builder (drag-and-drop blocks, add all 9 block types, scope, gating, due/completion rules, dependencies, conditions), impact preview, student-view preview, publish (manager) with add-to-existing choice, legacy JSON import (credentials, externalAccount, Livewire keys stripped), AI generate/improve (forced to draft).
- Knowledge editor (versions, rollback, publish gate), document types, writing templates, blog CMS with required checks.
- Tests: `src/app/(admin)/admin/catalog/__tests__` (logic, RBAC matrix 31 actions x 8 roles + unauthenticated, publish-never-auto).

## Catalogue module (J2 owns `src/modules/catalog`)
- `CatalogService = CatalogApi + CatalogAdminApi` (`api.ts`, `admin-api.ts`). Two implementations behind it: Prisma on schema v2 (`prisma.ts`, mappers in `mappers.ts`) and an in-memory twin (`memory.ts`, state in a `globalSingleton`). Fake mode = shared in-memory state seeded from the fixtures; `createCatalogFake(seed)` still returns a fresh isolated one (matching/guides fakes use it).
- `configureCatalog(deps)` (exported from `index.ts`): Prisma when `deps.db` is set, otherwise the shared in-memory catalogue; events go to `deps.events` (`edition.published` on `publishEdition`). `archiveScholarshipEdition(id)` is implemented (the container's expiry job probes it).
- Covers: universities (+merge = deactivate, never delete), programmes (+merge keeps a redirecting slug), editions (draft / in_review / published, published rows are frozen, `upsertEdition` can never publish), code history, admission periods, versioned portal URL templates, SI flag, link health, scholarships + editions + requirements + sources + links (with source), public reads only ever see published rows.
- Tests: `src/modules/catalog/__tests__/catalog.contract.test.ts` runs the same 14 scenarios against memory and against Prisma on PGlite (`__tests__/pg.ts` applies both migrations into schema `uniplanr`). No live database is ever touched. devDeps added: `@electric-sql/pglite` 0.4.3, `@electric-sql/pglite-socket` 0.1.3 (already in the lockfile transitively; run `npm install` to refresh its root entry).
- Contract <-> DB mapping notes (lossy spots): money is minor units in contracts, whole-currency decimals in the DB (x100; zero-decimal currencies need a per-currency exponent); `Scholarship.kind` rides on `scope` (si=list, university=university, external=criteria); degree `secondary`/`phd` map to `other`/`doctoral`; contract `reviewStatus: "archived"` maps to `status: archived`; edition `deadlines` JSON is stored whole in `deadline_rounds` and mirrored into the two deadline columns; `tuition.euFree/provenance` and source quotes live in `field_meta`.
- Admin screens no longer hold a private catalogue: `_lib/repo.ts` only applies the review rules (lifecycle, maker-checker, roll-forward cloning) and delegates storage to the service. `_lib/store.ts` keeps only things with no table yet: university files, knowledge version history, document types, writing templates, blog posts.
- New forms: `/admin/catalog/editions/new` (draft edition for a programme + period), `/admin/steps` "New step" (opens the builder) and "New track". End-to-end tests: add university -> programme -> period -> edition -> submit -> second person publishes -> appears in public search; add a step.

## Next
- Swap the remaining `_lib/store.ts` bits (files, knowledge versions, document types, writing templates, blog posts) for WS-A repositories; swap `_components/ui.tsx` for J1 `_ui`; use WS-C components.
- Wire WS-D roll-forward matching and SI PDF parser when they land; AI tasks when WS-F registers steps.* handlers.
- XLSX import (CSV/JSON done); AI-summary column in review queue comes from WS-D `summary`.

## Blocked
- Nothing hard. Using fakes: catalog/ingestion/guides/knowledge/ai modules.

## Asks
- WS-F: `KnowledgeApi.listEntries`; steps.generate/improve schemas (I expect output `{templates}` / `{template, notes}`).
- WS-D: job listing/costs, roll-forward service, SI parser, `approve` must not publish.
- WS-A: tables listed in my NEED (store.ts header). WS-J1: authorize before schema validation in adminAction.
- WS-F: `GuidesApi.saveTrack(track: Track, actorId: string): Promise<Track>` so "New track" works (the action is duck-typed and reports `provider_unavailable` until it exists).
- WS-A: `scholarship.funder_mission text` (currently carried in `scholarship_edition.field_meta.funderMission`), and a unique `university.university_code` if wanted (the service checks it in code).
- WS-R: container `withCatalogEvents` and the service both emit `edition.published`; handlers are idempotent so double delivery is harmless, drop one side when convenient.

## Integration to-do (from WS-H)
- After merging WS-H, call `revalidateCatalog({editionId, programSlug})` (src/app/(catalog)/_lib/revalidate.ts) from the publish paths: `publishEdition` and `bulkStatus` in `src/app/(admin)/admin/catalog/actions.ts`, and the programme/university saves. Not wired yet because that file is not on this branch.

- Moved under /admin/* (route-group collision fix from WS-J1); step builder is dynamic-imported, page data fetched in parallel, loading.tsx per area.

## Steps and Knowledge rework (branch claude/admin-steps-scope-7d4526)

- Steps page is a journey map: Track + Scope picker (Global, Country, University, Programme edition, Scholarship). Each step is tagged Inherited from X (read-only, with Override and Hide here), Added here, Overridden here or Hidden. Override and hide create DRAFT templates at that scope (same key, `overridesTemplateKey`); publishing stays a manager action.
- "Preview as a student" (country, university, edition): published only, most specific wins, hides removed. Pure logic in `steps/_lib/scope.ts`.
- Countries overview: countries x tracks with own/shown counts and draft/published/missing; "Missing visa steps for X" warnings; copy steps between countries (drafts, sources cleared); "Draft with AI" per country, or "AI not configured".
- Visa/residence/permit tracks default to Country and require one (`isCountryScopedTrack`).
- Scholarship plans: `steps/_lib/scholarship-plan.ts` runs the real `resolveTemplates` over `scholarshipSubplan` plus stored Scholarships-track templates. Shown on the scholarship page, in the map (scope = Scholarship), and on ingestion review items (with gap flags: no deadline, no documents, no apply link, no source).
- Knowledge: intro ("Facts the chat assistant uses. Not student steps"), country/level/track tags (level stored as `level:<x>` in `appliesTo.audiences`), country/track/level/status filters, related steps both ways (derived from tags, nothing stored).
- Tests (PGlite and memory): scope resolution, actions, scholarship sub-plan + scoped override in a real guide.
- Known engine gaps (WS-F): the resolver applies only Global, Country and Scholarship scopes to scholarship steps (University scope never matches there); the student plan keys scholarship steps by the scholarship EDITION id, so a scholarship-scoped template must target the edition id; at equal specificity an override needs a higher version than the generated step to win.
