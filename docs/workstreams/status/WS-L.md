# WS-L billing + crypto: status
Branch `claude/billing-0d79a5` (merged `ws-0/foundations` for contracts). Not pushed.

## Done
- `src/lib/crypto`: envelope AES-256-GCM (per-record DEK, master key ids, rewrap rotation, AAD-bound context), `Secret` redaction, `PortalVault` (share/revoke/expire/purge/handover, student + assigned advisor only, 2FA + reason, audit hook, tamper tests).
- `src/modules/billing`: plan catalog as data (Free/Pro/Premium, regional tiers NG/global), `getEntitlements`, `checkBudget` (degrade, one upgrade offer per period), `recordUsage` (idempotent by ref, llm+sms), `consumeDocumentSlot` (atomic, idempotent) + `consumeRevision`, `requireFeature` upgrade hints, admin grants, cost summary, fake that simulates each plan, coupons, versioned terms + copy lint.
- Payments: `PaymentProvider` + Stripe, Paystack, Flutterwave (v3 hosted link), Remita (skeleton), routing with fallback, one order model, replay-safe webhooks, refunds, daily reconcile, encrypted write-only provider config (env wins).

- Prisma repositories (`src/modules/billing/db/*`) behind the existing ports: plan catalog (`plan`, `plan_price`, `setting` for AI access mode), `subscription`, `usage_record`, `document_slot_ledger` (+ `document_project.revisions_used`), `entitlement_grant`, `payment_order`, `payment_event`, `payment_provider_config`, `coupon`/`coupon_redemption`, `consent_log` (terms), `portal_access`. In-memory repos kept for tests and memory mode.
- `configureBilling(deps)` (WS-R contract): Prisma stores when `deps.db` is set, memory otherwise. Also exports `handleWebhook(provider,{headers,rawBody})`, `getDataParticipant()`, `setBillingAuditSink(fn)`, `getBillingRuntime()`. The runtime lives in `globalSingleton("billing.runtime")`. `MODULE_BILLING=real` now returns the real `BillingApi` (`real.ts`: entitlements, budget, usage, slots, plans, checkout).
- Repository tests on PGlite (`db/repos.test.ts`, 14 tests; both migrations applied; nothing touches Supabase).

## Next
- Next route handlers (webhooks need RAW body, call `handleWebhook`), `/upgrade` UI (wave 2).
- Bootstrap: call `setBillingAuditSink` with the admin audit writer; pass `UNIPLANR_MASTER_KEYS` + `UNIPLANR_MASTER_KEY_ID` in env (read lazily; only provider credentials and the portal vault need them).
- Real-key sandbox pass for every adapter before go-live.

## Blocked / unverified (read before enabling a provider)
- Paystack: docs pages returned 403; request shapes from the official OpenAPI repo; the newer `Paystack-Signature` format is UNVERIFIED (legacy `x-paystack-signature` is implemented too). No failure event exists: reconcile sweeps.
- Flutterwave: v3 used because v4 has no documented hosted link; confirm v3 deprecation timeline.
- Remita: public docs are stubs. Adapter is a skeleton; endpoint paths only. Notifications are hints confirmed via status(); refunds manual. Needs Remita's integration pack + sandbox before enabling. Owner to confirm Remita is still needed.
- Stripe: `payment_status` enum and `payment_intent_data` sub-keys taken from docs summary; sandbox check pending.

## Asks
- WS-0: `src/modules/_tests/fakes.test.ts` "defaults to fake..." expects `MODULE_BILLING=real` to throw "no real implementation"; billing is now real, so that assertion must use a module that is still unimplemented (or be dropped). It is the only failing test.
- WS-A / admin UI: `payment_provider_config` CHECK forbids `enabled` without stored credentials, so provider credentials supplied only by env (`STRIPE_SECRET_KEY` etc.) cannot be switched on in the DB row: save them through the admin (encrypted) or accept that env-only providers have no routing row. Billing now throws "Save <provider> credentials before enabling it".
- WS-A: seeded `plan_price` rows have no `region`, so NGN pricing (legacy NG tier) is absent from the DB catalog; add region-tagged NGN rows to the seed if Nigeria should be priced locally. Coupons support `percent_off` only (not `amount_off_minor`).
- WS-A: tables needed beyond your list: `payment_event` unique(provider,eventId); usage ref unique(userId,kind,ref); slot ledger unique(userId,targetType,targetId,docType) + `revisions_used`; `subscription.order_id`; grants (extra document slots + expiry); coupon redemptions (code,orderId,userId); terms_acceptance(userId,version).
- WS-0: re-export billing types; webhook route needs raw body (no JSON parsing before verify).
- WS-J/WS-I: setCredentials/updateSettings need RBAC (billing permission, 2FA, recent login) before calling ProviderConfigService.

## Deps added: devDependencies `@electric-sql/pglite@0.4.3`, `@electric-sql/pglite-socket@0.1.3` (pinned to the versions bundled by `@prisma/dev`; unpinned ones fail ERESOLVE). Used only by `db/pglite-harness.ts`.

## Schema mapping (from WS-A, claude/schema-v2-43b958)
- Revisions: `document_project.revisionsUsed` (ledger is append-only), so the Prisma `DocumentSlotStore.incrementRevision` writes there.
- Terms acceptance: `consent_log` (kind terms, version, context), not a separate table.
- Grants: `entitlement_grant`; subscriptions: currentPeriodStart/End + orderId + periodKind; `portal_access.guideId` = applicationId, `source` = origin.
- Provider credentials: keep `keyId` populated alongside the envelope (CHECK constraint).

## Repository notes
- Ids for orders/subscriptions are uuids (`randomUUID`) on the Prisma path. User contact (email, country) comes from `app_user`.
- Order anonymise on account deletion: orders are re-pointed to a tombstone user (`deleted-user@uniplanr.invalid`) and lose `checkout_url`/metadata; they are kept for tax.
- Usage `tokensIn/out` are stored summed as `quantity`; latency/success have no column. The plan at call time goes in `ref_type`.
- Upgrade-offer markers are `setting` rows `billing.offer:<user>:<period>`. Dedupe paths use INSERT .. ON CONFLICT DO NOTHING (no aborted transactions).
- One enabled mode per provider (enabling live disables test). `payment_provider_config` settings and credentials share a row; the credential hint is in `routing.hint`.
