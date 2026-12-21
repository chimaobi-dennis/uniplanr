# Workstream briefs

Start every agent with: `docs/REBUILD_PLAN.md` + its own brief here. One agent per workstream, one git worktree per agent, branch `ws-<id>/<topic>`.

| Brief | Wave |
|---|---|
| [WS-0 Lead / integrator](WS-0-lead.md) | 0 |
| [WS-A Data, schema v2, ETL](WS-A-data.md) | 1 |
| [WS-B Accounts, auth, privacy](WS-B-accounts.md) | 1 |
| [WS-C Design system and shell](WS-C-design.md) | 1 |
| [WS-D Ingestion pipeline](WS-D-ingestion.md) | 1 |
| [WS-E Matching and eligibility](WS-E-matching.md) | 1 |
| [WS-F Knowledge and guide templates](WS-F-knowledge-guides.md) | 1 |
| [WS-G Chat agent](WS-G-chat.md) | 1–2 |
| [WS-H Public catalogue pages](WS-H-catalogue.md) | 2 |
| [WS-I Student workspace](WS-I-student.md) | 2 |
| [WS-J Admin console](WS-J-admin.md) | 2 |
| [WS-K Notifications](WS-K-notifications.md) | 2 |
| [WS-L Billing, plans, entitlements](WS-L-billing.md) | 2 |
| [WS-M Documents and AI writing from programme context](WS-M-documents.md) | 2 |
| [WS-N AI gateway](WS-N-ai-gateway.md) | 0–1 |
| [WS-Q QA, evals, security](WS-Q-qa.md) | 1–3 |

Also read `docs/LEGACY_PARITY.md` (what the old app did that must be preserved, deferred or dropped) and `docs/ADMIN_PLAN.md`.

## Brief template (for new workstreams)

```
# WS-x Name
Mission · Owns (paths) · Consumes (module APIs) · Provides (module API + fake) ·
Deliverables · Targets (measurable) · Out of scope · Notes/risks
```

## Status files
Each agent updates `status/WS-x.md`: Done / Next / Blocked / Asks. Keep it under 30 lines.
