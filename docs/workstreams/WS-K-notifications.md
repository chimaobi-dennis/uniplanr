# WS-K Notifications and reminders

**Mission:** timely, relevant, never spammy nudges that keep students on track.

**Owns:** `src/modules/notifications/**`, email templates, Inngest schedules for reminders.

**Provides:** `notify(user, event)`, preferences, in-app inbox API, digest builder.

**Channels by plan (REBUILD_PLAN §4.1):** Free = email + in-app; Pro and Premium = SMS + email + in-app (Premium adds advisor-triggered nudges). One reminder engine decides *what and when*; `billing.getEntitlements().channels` decides *which channels*.

**Legacy defaults to port (LEGACY_PARITY §A cadences, M10):** deadline alerts 30/14/7/3/1 days and overdue +1/+3/+7 twice daily; verification reminders days 1-9 and 14; welcome series 1/3/7; profile completion every 3 days max 3; weekly recommendations (activity conditions); abandonment 1/3/7; payment reminders 2/5/10; reactivation 14/30. New "event date" reminders (visa appointment). Inbox model: types (application, advisor, document, payment, deadline, system), priority, action link/label, related object, read/unread, delete-read, 30-day cleanup. Email statuses queued/sent/delivered/opened/clicked/bounced/failed with default limits and alert thresholds.

**Deliverables:** Brevo adapter (+ fake); **SMS adapter** behind a provider interface (+ fake), with per-country routing and cost table, delivery receipts, opt-in/STOP handling, sender-ID/template registration where a country requires it, quiet hours by time zone, monthly cap per plan, automatic **email fallback** on SMS failure; templates (welcome/verify, plan created, deadline approaching, step stalled, requirement/deadline changed, advisor note, receipt); reminder scheduler driven by guide deadlines and `program.changed` events; in-app notifications; user preferences and one-click unsubscribe; rate limits and quiet hours by time zone; delivery log and bounce handling.

**Targets:** T7, T15 (SMS only to verified, opted-in numbers; STOP honoured immediately; SMS cost logged per message for the E8 dashboard); no duplicate sends (idempotency keys); a changed deadline notifies affected students within 15 minutes of publish; all emails respect "we never submit for you" copy rules; template snapshot tests.

**Legacy reference:** `legacy/app/Services/BrevoService.php`, `EmailTriggerService.php`, and the `docs-old` email guides.
