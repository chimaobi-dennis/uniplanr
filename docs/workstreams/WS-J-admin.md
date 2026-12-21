# WS-J Admin console

**Mission:** let a small team run the catalogue, students, content, plans and AI settings with confidence. **Full spec: `docs/ADMIN_PLAN.md`** (read it first; it covers what the legacy admin did, the screens, the yearly roll-forward, RBAC and the security rules).

**Owns:** `src/app/(admin)/**`, `src/modules/admin/**` (RBAC/`can()`, audit writer, admin-only services).

**Consumes:** `ingestion`, `catalog`, `knowledge`, `guides` (templates), `accounts`, `billing`, `notifications`, `documents`, `ai`. **Provides:** the admin UI and `can(user, permission, resource)`, `audit.record(...)`.

**Wave 1 (early, others need it):** admin shell and layout (with WS-C), **RBAC and `can()`**, **append-only audit log**, 2FA gating (with WS-B), admin route guard, dashboard skeleton with real metrics hooks. Ship the fakes so other workstreams can register their admin screens.

**Wave 2 deliverables (in this build order):**
1. AI console (providers, models, task routes, fallbacks, test-before-activate, spend, kill switches), on `ai` services (WS-N).
2. Knowledge base editor and the **step builder** (ADMIN_PLAN §3.6): tracks, phases, drag-and-drop content blocks (text, video, alert, buttons with actions, forms that can write to profile/events, document checklist, programme picker, notes), conditions, due-date and completion rules, dependencies, scope overrides, plan gating, versions with affected-plans preview, student-view preview/simulator, legacy JSON import, and **AI generate/improve/check** (`steps.generate`, `steps.improve`; drafts only).
3. Catalogue: universities, programmes and **editions**, typed requirements editor, ingestion dashboard and **review queue with field-level diff**, **roll-forward wizard** (with AI match suggestions, discontinued hints, diff summaries, anomaly flags and a pre-run cost preview, ADMIN_PLAN §2.1a), staleness board, duplicate merge, bulk actions and CSV/JSON import with dry run.
4. Users and students: server-paginated list and filters, detail tabs, impersonation (logged, time-boxed), GDPR export/delete queue, bulk export and segment messaging; **advisor workspace** (assignment, review documents, notes into the plan).
4b. **Scholarships**: SI cycle wizard (PDF upload → parsed rows → match/queue → diff → publish), manual create, bulk linking by university/field/CSV, dedupe, expiry, and a **scholarship requirements editor** (application mode, apply link, documents with limits/templates, verbatim essay prompts, references, criteria, deadlines) with source quotes, diff review and staleness board (ADMIN_PLAN §2.3b); **Admission periods and portal link templates** editor with link-health status.
5. **Payment provider settings** (Stripe, Paystack, Flutterwave, Remita: enable, test/live, write-only encrypted keys, webhook verify, test connection, routing by country/currency; ADMIN_PLAN §3.7). Plans, coupons, payments and refunds; email/SMS console (templates, rules, queue, logs); blog/content; system pages (audit viewer, jobs, feature flags, settings).

**Legacy parity:** contributor/manager maker-checker (M2), university fields (M3), document-type catalogue and template editors (M7, M19), editorial-copy lane (M5), 1:1 email composer (M11), XLSX/PDF exports (M17), support-channel settings (S6), no secrets editable in the UI (M16), `AiSqlController` dropped (M15).

**Portal access sharing (ADMIN_PLAN §3.3a):** advisor reveal (2FA, audited, student notified), student share/revoke UI (with WS-I), auto-expiry job; support/admin/owner cannot reveal.

**Targets:** A1–A16, T20, T21 (ADMIN_PLAN §6), T5, E9; every admin route and server action calls `can()`; authority comes from the session only (never a user id in the URL or body); every write and sensitive read audited; e2e: ingest → review → publish → appears publicly, and roll-forward on a seeded catalogue.

**Out of scope:** the underlying services (each module owns its own logic; WS-J only composes them), student-facing UI.

**Legacy reference:** `legacy/resources/js/react-dashboard/src/pages/admin/*`, `legacy/app/Http/Controllers/Api/ApplicationController.php`, `AdminEmailController.php`, `DataManagementController.php`. **Do not port** its authorization model (admin id in URL, unprotected endpoints) or any debug/db-info routes.
