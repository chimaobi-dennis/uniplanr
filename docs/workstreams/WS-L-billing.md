# WS-L Billing and premium advisor

**Mission:** monetise human guidance without gating the core plan.

**Owns:** `src/modules/billing/**`, `src/app/(student)/upgrade/**`, Stripe webhooks route.

**Provides:** `createCheckout(user, plan)`, `getEntitlements(user)`, webhook handler, advisor assignment API, advisor notes API.

**Deliverables:** Stripe Checkout + customer portal + webhooks (signature verified, idempotent); plans per owner decision (subscription / package / credits); entitlements consumed by other modules via `getEntitlements`; advisor assignment, notes, and document review hand-off (with `documents`); receipts via `notifications`; Remita only if the owner confirms it is still needed; refund and failure paths; test mode end to end before any live key.

**Targets:** T9; webhooks replay-safe; no secret keys in client; entitlement changes reflect in < 5 s; tests with Stripe fixtures; payments never described as university application fees.

**Legacy reference:** `legacy/docs-old/PAYMENT_QUICK_REFERENCE.md`, `legacy/docs/*PAYMENT*`.
