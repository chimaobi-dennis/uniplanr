# WS-L Billing, plans, entitlements and advisor

**Mission:** run the plan ladder (Free → Pro → Premium) and keep AI cost sustainable, without ever gating the admission process.

**Owns:** `src/modules/billing/**`, `src/app/(student)/upgrade/**`, Stripe webhooks route, `evals/cost/**`.

**Provides (Wave 1, early, others depend on it):** `getEntitlements(user)`, `checkBudget(user, estimate)`, `recordUsage(user, usage)`, a fake that can simulate each plan. **Wave 2:** `createCheckout(user, plan, period)`, customer portal, webhook handler, advisor assignment and notes APIs.

**The plan ladder** (see REBUILD_PLAN §4.1): Free (self-guided, full admission plan, eligibility matching, fair-use AI budget, scholarship teaser, optional 1 starter document), Pro (scholarship matching and track, bigger budget, **a set number of AI documents per period with a revision allowance**), Premium (human advisor on top, higher or fair-use-unlimited documents, human document review). Plans, prices, credits and budgets are **data** (Stripe products + a config table), not code.

**Deliverables**
1. `Entitlements` contract: `plan`, `features` (`scholarshipMatching`, `aiDocuments`, `advisor`), `aiBudget` (remaining, resets_at), `documents: {limit, used, resetsAt, revisionsPerDocument}`, `channels: {sms: boolean, smsMonthlyCap, smsUsed}`; `consumeDocumentSlot(user, target{type: program_edition|scholarship_edition, id}, docType)` is atomic and idempotent (a slot is consumed on first draft of a programme+type, not on opening the editor). Single source of truth read by chat tools, services and UI.
2. **Metering:** every LLM call records tokens/cost against user + conversation + feature; budgets enforced before the call; **graceful degradation** when exhausted (knowledge-base/template answers, plan stays usable, one upgrade offer).
3. Stripe Checkout, monthly **and season pass**, regional price tiers, customer portal, signature-verified idempotent webhooks, proration/upgrade/downgrade, refunds and failure paths; test mode end to end before any live key. Remita only if the owner confirms it is still needed.
4. Premium advisor: assignment, capacity, notes written into the plan, document-review hand-off (with `documents`), SLA fields; advisor role UI lives in WS-J/WS-I.
5. SMS metering: each SMS recorded against the user's monthly cap and its real provider cost; cap reached means email only (never silent loss).
6. Cost dashboard data (per plan, per user, per feature, including SMS) for WS-J; alerts when limits from E8 are breached.
7. Receipts and billing emails via `notifications`.

**Legacy parity (S12, S22, M12, M13):** terms-acceptance gate with a versioned, rewritten copy (no "non-refundable application fees" or partner-sharing language); ETL honours unexpired access and invoices and **ignores legacy credits** (owner compensates later via an admin grant of plan time or document slots); Remita decision; unused coupons migrate, promotion tasks deferred; global `ai_access` mode kept as a beta/open-access flag.

**Payment providers (T21, A16):** adapters for Stripe, Paystack, Flutterwave and Remita behind one `PaymentProvider` interface (checkout, webhook verify, refund, status, reconcile, capabilities: currencies/countries/methods); provider credentials read from the encrypted store (write-only, env override) via `getProviderConfig`; routing by country/currency with fallback; one `order` model; per-provider webhook tests with fixtures; daily reconciliation. Verify each provider's current API and approval requirements from its docs at implementation.

**Targets:** T11, T13, T14 (limits part), E8; webhooks replay-safe; no secret keys on the client; entitlement changes visible in < 5 s; every gated tool and route has a test for each plan; copy never calls payments university application fees.

**Legacy reference:** `legacy/docs-old/PAYMENT_QUICK_REFERENCE.md`, `legacy/docs/*PAYMENT*`, `legacy/app/Services/AIMatchingService.php` (the old free/premium split, now replaced by this ladder).
