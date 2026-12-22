# Vendors, data processing agreements and transfers (draft)

Status: **draft for the owner to complete.** This lists every outside service the code can send personal data to, what it receives, and what is still needed. A row is not "done" until a signed DPA is on file and the region is confirmed. Nothing here is legal advice; have counsel review it before it is published as the privacy notice's sub-processor list.

Personal data we hold: account (email, name, phone), student profile (nationality, qualifications, goals, grades), chat transcripts, generated documents (CV, motivation letters, which can contain anything the student typed), consent records, notification history, portal-access vault entries (encrypted), payment status.

| Vendor | Used for | Personal data it sees | Region to confirm | DPA / SCCs | Switch to turn it off |
|---|---|---|---|---|---|
| Supabase (Postgres) | Primary database | Everything above | Project must be in an EU region (decision in `docs/supabase.md`); record the exact region | Supabase DPA (accept in dashboard) | n/a (core) |
| Vercel | Hosting, edge, logs | Request metadata, IP addresses; app logs (redacted by the app logger) | Function region set to match the database | Vercel DPA (self-serve) | n/a (core) |
| Anthropic (via the AI gateway) | Chat, document drafting, extraction | Prompts: profile fields the student chose to share, chat text, document text | US by default; ask for the EU/zero-retention option if offered | Anthropic commercial terms and DPA | `MODULE_AI=fake` stops all calls |
| OpenRouter (fallback model route, if enabled in settings) | Fallback when the primary route fails | Same as Anthropic when it is used | US | OpenRouter terms; check training and retention settings per model | Disable the route in admin AI settings |
| Brevo | Transactional email, reminders | Email address, name, message content | EU (Brevo is a French company; confirm sending region) | Brevo DPA (in account settings) | Unset `BREVO_API_KEY` |
| Twilio | SMS outside Nigeria | Phone number, message text (codes and reminders) | US with EU options; set the regional edge if available | Twilio DPA (self-serve) | Unset `TWILIO_*` |
| Termii | SMS in Nigeria | Phone number, message text | Nigeria | Termii terms; request a written DPA | Unset `TERMII_*` |
| Stripe / Paystack / Flutterwave / Remita | Payments | Name, email, amount, card handled by the provider only (the app never sees card numbers) | Per provider | Each provider's DPA; they are independent controllers for card data | Per-provider keys in billing settings |
| Sentry | Error reports | Stack traces and request metadata; the app scrubs emails, phones, tokens and bodies before sending (`src/lib/log/sentry-scrub.ts`) | Choose the EU data region when creating the project | Sentry DPA | Unset `SENTRY_DSN` |
| Upstash (optional) | Shared rate-limit counters | Hashed or opaque keys such as an IP address or user id; no content | Choose the EU region | Upstash DPA | Unset `UPSTASH_*` (falls back to the database) |
| Inngest | Scheduled jobs (reminders, retention) | Job payloads carry ids and counts only, never message text | Confirm Inngest's region | Inngest DPA | Self-hostable; or pause the functions |
| Cloudflare Turnstile | Bot check on sign-up and sign-in | IP address, browser signals | Global | Cloudflare DPA (self-serve) | Unset `TURNSTILE_*` |

## Open items for the owner
1. Accept or sign each DPA above and record the date and who signed (add a column or a ticket link).
2. Confirm the Supabase project region and the Vercel function region are both in the EU and write them in the table.
3. Decide the basis for transfers to the US (Anthropic, OpenRouter, Twilio): standard contractual clauses plus a transfer assessment, or the EU-US Data Privacy Framework where the vendor is certified. Counsel to confirm.
4. **Minors**: decide the policy for applicants under 18 (block, or parental consent). The sign-up flow currently does not ask for age.
5. Publish the sub-processor list in the privacy notice and give users notice of changes.
6. Nigeria (NDPA 2023) and the UK/EU rules differ on some points (for example registration with the regulator for large processors); counsel to confirm which apply at launch.

## Retention, as implemented
| Data | Kept | Mechanism |
|---|---|---|
| Anonymous visitor sessions and their chats | 30 days after creation, unless claimed by an account | Inngest cron `data-retention`, daily 03:20 UTC |
| Signed-in chat transcripts | 12 months after the last message | same job |
| Audit log | 24 months; the database refuses to delete newer rows | same job, plus trigger `audit_log_guard` |
| Soft-deleted documents | 30 days | cron `document-purge` |
| Account and everything it owns | Deleted at the user's request; participants (chat, documents, billing, guides, catalog) delete their own rows | `deleteUser` in accounts |
| Payment records | As the law requires (not auto-deleted) | Billing owns this; owner to set the period |
| Backups | Age out with the Supabase backup window (see `docs/security/backup-restore.md`) | Provider |

Windows can be shortened with `RETENTION_ANONYMOUS_SESSION_DAYS` and `RETENTION_CHAT_DAYS`. The audit window cannot be set under 730 days. Chats are judged by last activity; nothing links a transcript to a saved plan, so a plan keeps its own data but the transcript itself ages out.
