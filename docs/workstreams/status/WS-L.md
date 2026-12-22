# WS-L billing + crypto: status
Branch `claude/billing-0d79a5` (merged `ws-0/foundations` for contracts). Not pushed.

## Done
- `src/lib/crypto`: envelope AES-256-GCM (per-record DEK, master key ids, rewrap rotation, AAD-bound context), `Secret` redaction, `PortalVault` (share/revoke/expire/purge/handover, student + assigned advisor only, 2FA + reason, audit hook, tamper tests).
- `src/modules/billing`: plan catalog as data (Free/Pro/Premium, regional tiers NG/global), `getEntitlements`, `checkBudget` (degrade, one upgrade offer per period), `recordUsage` (idempotent by ref, llm+sms), `consumeDocumentSlot` (atomic, idempotent) + `consumeRevision`, `requireFeature` upgrade hints, admin grants, cost summary, fake that simulates each plan, coupons, versioned terms + copy lint.
- Payments: `PaymentProvider` + Stripe, Paystack, Flutterwave (v3 hosted link), Remita (skeleton), routing with fallback, one order model, replay-safe webhooks, refunds, daily reconcile, encrypted write-only provider config (env wins).

## Next
- Prisma-backed stores once WS-A schema merges; Next route handlers (webhooks need RAW body), `/upgrade` UI (wave 2).
- Real-key sandbox pass for every adapter before go-live.

## Blocked / unverified (read before enabling a provider)
- Paystack: docs pages returned 403; request shapes from the official OpenAPI repo; the newer `Paystack-Signature` format is UNVERIFIED (legacy `x-paystack-signature` is implemented too). No failure event exists: reconcile sweeps.
- Flutterwave: v3 used because v4 has no documented hosted link; confirm v3 deprecation timeline.
- Remita: public docs are stubs. Adapter is a skeleton; endpoint paths only. Notifications are hints confirmed via status(); refunds manual. Needs Remita's integration pack + sandbox before enabling. Owner to confirm Remita is still needed.
- Stripe: `payment_status` enum and `payment_intent_data` sub-keys taken from docs summary; sandbox check pending.

## Asks
- WS-A: tables needed beyond your list: `payment_event` unique(provider,eventId); usage ref unique(userId,kind,ref); slot ledger unique(userId,targetType,targetId,docType) + `revisions_used`; `subscription.order_id`; grants (extra document slots + expiry); coupon redemptions (code,orderId,userId); terms_acceptance(userId,version).
- WS-0: re-export billing types; webhook route needs raw body (no JSON parsing before verify).
- WS-J/WS-I: setCredentials/updateSettings need RBAC (billing permission, 2FA, recent login) before calling ProviderConfigService.

## Deps added: none (node:crypto, zod).

## Schema mapping (from WS-A, claude/schema-v2-43b958)
- Revisions: `document_project.revisionsUsed` (ledger is append-only), so the Prisma `DocumentSlotStore.incrementRevision` writes there.
- Terms acceptance: `consent_log` (kind terms, version, context), not a separate table.
- Grants: `entitlement_grant`; subscriptions: currentPeriodStart/End + orderId + periodKind; `portal_access.guideId` = applicationId, `source` = origin.
- Provider credentials: keep `keyId` populated alongside the envelope (CHECK constraint).
