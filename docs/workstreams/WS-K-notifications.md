# WS-K Notifications and reminders

**Mission:** timely, relevant, never spammy nudges that keep students on track.

**Owns:** `src/modules/notifications/**`, email templates, Inngest schedules for reminders.

**Provides:** `notify(user, event)`, preferences, in-app inbox API, digest builder.

**Deliverables:** Brevo adapter (+ fake); templates (welcome/verify, plan created, deadline approaching, step stalled, requirement/deadline changed, advisor note, receipt); reminder scheduler driven by guide deadlines and `program.changed` events; in-app notifications; user preferences and one-click unsubscribe; rate limits and quiet hours by time zone; delivery log and bounce handling.

**Targets:** T7; no duplicate sends (idempotency keys); a changed deadline notifies affected students within 15 minutes of publish; all emails respect "we never submit for you" copy rules; template snapshot tests.

**Legacy reference:** `legacy/app/Services/BrevoService.php`, `EmailTriggerService.php`, and the `docs-old` email guides.
