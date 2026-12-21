# WS-K notifications: status

**Branch:** claude/notifications-6573ad (ws-0/foundations merged). Owned: `src/modules/notifications/**`.

## Done
- Rule engine (`rules.ts`, `config.ts`): legacy cadences as defaults, configurable (`defaultRules()` ← email_rule overrides): deadline 30/14/7/3/1 before and +1/+3/+7, event-date (visa) -7/-3/-1/0, verification d1-9 + d14, welcome 1/3/7, profile completion (after 2d, every 3d, max 3), weekly recommendations (viewed + active 7d + 14d gap), abandonment 1/3/7, payment 2/5/10, reactivation 14/30. Stale reminders are skipped, never sent late.
- Idempotency by (user, rule, period); a changed deadline cancels pending reminders and plans new ones (`scheduleSubject`, `onDeadlineChanged`).
- Channel planning (`channels.ts`): Free = email+in-app; Pro/Premium add SMS (verified, opted-in, under cap, country routable), STOP honoured immediately (also cancels queued SMS), email fallback, quiet hours by student zone (SMS/email deferred, in-app immediate).
- Adapters + fakes (`adapters.ts`): Brevo email, SMS router with country table, segment cost, receipts. Delivery log, 3 retries at 30 min, limits 100/h 1000/d, alerts (`service.ts`).
- Templates + copy policy + snapshots (`templates.ts`); in-app inbox (`stores.ts`); contract-shaped API (`real.ts`, `fake.ts`); rich harness `createNotificationsHarness` for tests (`harness.ts`).
- 94 tests in `__tests__/`.

## Next
- Prisma-backed stores (WS-A tables) and wiring real ports: billing `getEntitlements().channels` + `recordUsage`, guides `listDeadlines/listEventDates/diffDeadlines` (adapter in `guides-adapter.ts`), accounts contact/prefs.
- Inngest schedule calling `service.tick` twice daily + every 15 min for sends/retries; `notify.personalize` via `ai.registerHandler` (PersonalizerPort is ready; output is copy-policy validated, static fallback).
- Real Brevo/SMS provider adapters (no network used here). Deadline-change latency target (15 min) needs the 15-minute tick.

## Blocked
None.

## Asks
- WS-0: contract `Deadline` has `label` (used as title); `NotifyEvent.key` maps to template key. Please add optional `category`/`priority` to NotifyEvent if callers need to set them (currently inferred per template in `real.ts`).
- WS-A: add `notification_preference.quietHours*` + `timezone` as announced; `phone_number.smsConsent` maps to `smsOptIn`.
- Overdue cadence: "twice daily" is the scheduler tick (`DEADLINE_TICKS_PER_DAY`), not duplicate sends.
- No new dependencies.
