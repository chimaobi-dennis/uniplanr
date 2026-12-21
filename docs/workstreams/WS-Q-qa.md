# WS-Q QA, evals, security and performance

**Mission:** make "done" objective and keep the whole system honest.

**Owns:** `tests/e2e/**`, `evals/**` (shared harness), `.github/workflows/evals.yml`, `docs/security/**`.

**Deliverables:** Playwright journeys (chat→plan, admin ingest→publish, premium checkout, legacy-user login, claim anonymous session); eval harness shared by chat/matching/ingestion/guides with datasets, scoring and a dashboard; nightly CI with cost cap; accessibility sweeps (axe) and Lighthouse budgets; load test of chat and catalogue; security review checklist (OWASP, authz tests that every route checks the session, rate-limit tests, secret scanning, dependency audit, prompt-injection suite); GDPR checklist (consent, export, delete, DPA list, retention); privacy-safe logging verification; **admin RBAC matrix tests** (A1: every admin route/action × every role, unauthenticated, and spoofed-id cases), **roll-forward tests** (A3/A4/A11, including seeded bad changes for anomaly flags), **reminder tests** (T15: channel per plan, SMS only when verified + opted in, STOP, caps, email fallback, deadline-change rescheduling, no duplicates), **plan-gating tests** (for each plan, every gated tool and route; direct API calls cannot bypass), **budget-exhaustion tests** (graceful degradation), cost simulations per plan against the E8 limits; **document-writing evals** (T14: programme-fact grounding, limit compliance, no invented personal facts, hostile-input tests, per-plan document limits and revision caps); launch readiness report mapping every target (T1–T10, E1–E8) to evidence.

**Targets:** all E-targets; a failing eval blocks merge for the owning workstream; launch gate = all P0 targets green with linked evidence.
