# WS-J Admin console

**Mission:** let a small team run the catalogue, content and users with confidence.

**Owns:** `src/app/(admin)/**`, `src/modules/admin/**`.

**Consumes:** `ingestion`, `catalog`, `knowledge`, `guides` (templates), `accounts`, `billing`, `notifications`. **Provides:** pages and admin-only services.

**Deliverables:** ingestion dashboard (sources, runs, failures, costs) and **review queue** UI (source vs extracted, field accept/edit, publish with diff); programme and university CRUD; knowledge base editor with `last_verified` and stale flags; step-template editor; user management (roles, advisor assignment, impersonation with audit); chat monitoring (anonymised transcripts, eval failures, cost); email template/settings; audit log viewer. Role checks from session only.

**Targets:** T5 workflow end to end; every admin write is audit-logged; admin 2FA enforced; no admin API takes a user id in the URL as authority; e2e: ingest → review → publish → appears on public page.
