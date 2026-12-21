# WS-Q QA, evals, security and performance

**Mission:** make "done" objective and keep the whole system honest.

**Owns:** `tests/e2e/**`, `evals/**` (shared harness), `.github/workflows/evals.yml`, `docs/security/**`.

**Deliverables:** Playwright journeys (chat→plan, admin ingest→publish, premium checkout, legacy-user login, claim anonymous session); eval harness shared by chat/matching/ingestion/guides with datasets, scoring and a dashboard; nightly CI with cost cap; accessibility sweeps (axe) and Lighthouse budgets; load test of chat and catalogue; security review checklist (OWASP, authz tests that every route checks the session, rate-limit tests, secret scanning, dependency audit, prompt-injection suite); GDPR checklist (consent, export, delete, DPA list, retention); privacy-safe logging verification; launch readiness report mapping every target (T1–T10, E1–E8) to evidence.

**Targets:** all E-targets; a failing eval blocks merge for the owning workstream; launch gate = all P0 targets green with linked evidence.
