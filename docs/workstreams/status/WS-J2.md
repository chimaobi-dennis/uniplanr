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

## Next
- Swap `_lib/store.ts` for WS-A repositories; swap `_components/ui.tsx` for J1 `_ui`; use WS-C components.
- Wire WS-D roll-forward matching and SI PDF parser when they land; AI tasks when WS-F registers steps.* handlers.
- XLSX import (CSV/JSON done); AI-summary column in review queue comes from WS-D `summary`.

## Blocked
- Nothing hard. Using fakes: catalog/ingestion/guides/knowledge/ai modules.

## Asks
- WS-F: `KnowledgeApi.listEntries`; steps.generate/improve schemas (I expect output `{templates}` / `{template, notes}`).
- WS-D: job listing/costs, roll-forward service, SI parser, `approve` must not publish.
- WS-A: tables listed in my NEED (store.ts header). WS-J1: authorize before schema validation in adminAction.
- WS-0: `catalog` module lacks admin list/read (draft editions); I keep my own store until then.

## Integration to-do (from WS-H)
- After merging WS-H, call `revalidateCatalog({editionId, programSlug})` (src/app/(catalog)/_lib/revalidate.ts) from the publish paths: `publishEdition` and `bulkStatus` in `src/app/(admin)/admin/catalog/actions.ts`, and the programme/university saves. Not wired yet because that file is not on this branch.

- Moved under /admin/* (route-group collision fix from WS-J1); step builder is dynamic-imported, page data fetched in parallel, loading.tsx per area.
