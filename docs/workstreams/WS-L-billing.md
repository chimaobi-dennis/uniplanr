# WS-L Billing, plans, entitlements and advisor

**Mission:** run the plan ladder (Free → Funding → Advisor) and keep AI cost sustainable, without ever gating the admission process.

**Owns:** `src/modules/billing/**`, `src/app/(student)/upgrade/**`, Stripe webhooks route, `evals/cost/**`.

**Provides (Wave 1, early, others depend on it):** `getEntitlements(user)`, `checkBudget(user, estimate)`, `recordUsage(user, usage)`, a fake that can simulate each plan. **Wave 2:** `createCheckout(user, plan, period)`, customer portal, webhook handler, advisor assignment and notes APIs.

**The plan ladder** (see REBUILD_PLAN §4.1): Free (self-guided, full admission plan, eligibility matching, fair-use AI budget, scholarship teaser), Funding (scholarship matching and track, bigger budget, more draft credits), Advisor (human advisor on top). Plans, prices, credits and budgets are **data** (Stripe products + a config table), not code.

**Deliverables**
1. `Entitlements` contract: `plan`, `features` (`scholarshipMatching`, `aiDrafting`, `advisor`), `aiBudget` (monthly tokens or credits, remaining, resets_at), `draftCredits`. Single source of truth read by chat tools, services and UI.
2. **Metering:** every LLM call records tokens/cost against user + conversation + feature; budgets enforced before the call; **graceful degradation** when exhausted (knowledge-base/template answers, plan stays usable, one upgrade offer).
3. Stripe Checkout, monthly **and season pass**, regional price tiers, customer portal, signature-verified idempotent webhooks, proration/upgrade/downgrade, refunds and failure paths; test mode end to end before any live key. Remita only if the owner confirms it is still needed.
4. Advisor: assignment, capacity, notes written into the plan, document-review hand-off (with `documents`), SLA fields; advisor role UI lives in WS-J/WS-I.
5. Cost dashboard data (per plan, per user, per feature) for WS-J; alerts when limits from E8 are breached.
6. Receipts and billing emails via `notifications`.

**Targets:** T11, T13, E8; webhooks replay-safe; no secret keys on the client; entitlement changes visible in < 5 s; every gated tool and route has a test for each plan; copy never calls payments university application fees.

**Legacy reference:** `legacy/docs-old/PAYMENT_QUICK_REFERENCE.md`, `legacy/docs/*PAYMENT*`, `legacy/app/Services/AIMatchingService.php` (the old free/premium split, now replaced by this ladder).
