# Launch readiness report

As of 22 December 2026, branch `integration/m0` (local; **nothing has been pushed**). Every statement below is either "verified" (a test or a command ran) or says what was not checked. The code passes `npm run check` (type check, lint, 1914 unit tests, production build). No real Supabase, payment provider, SMS provider, email provider, AI model or Sentry project has been contacted from this work: everything external ran against fakes or an in-process Postgres (PGlite, with every migration applied).

## 1. Needs the owner (no code can do these)
| # | What | Why it blocks launch |
|---|---|---|
| 1 | Push `integration/m0` and open the review/merge path | The work exists only on one machine |
| 2 | Set production environment variables in Vercel (`docs/ENV.md`; names only there) and confirm `GET /api/health` is 200 and, opened in a browser while signed in as an admin (2FA done), shows every module `real` (anonymous callers get only `{"status"}`) | The app refuses to start in production without the required ones |
| 3 | Run the database migrations on the real Supabase project and baseline Prisma (`docs/supabase.md`). Newest: `student_state`, `rate_limit`, `retention` | Tables the code needs do not exist yet there; **never run against live data without a backup (section on backups below)** |
| 4 | Check the Supabase plan, backups and PITR; split staging from production; do the restore drill | `docs/security/backup-restore.md` (nothing verified; document files are not covered by database backups) |
| 5 | Back up `CRYPTO_MASTER_KEY` and `AUTH_SECRET` outside Vercel | Losing the master key makes every provider key and portal-vault entry unreadable |
| 6 | Create accounts and keys: Brevo, Twilio and/or Termii, a payment provider per target country, Anthropic (and optionally OpenRouter), Sentry, Upstash (optional), Inngest, Cloudflare Turnstile; set webhook URLs and secrets | All of these run on fakes today |
| 7 | Sign DPAs, record regions, decide the transfer basis and the under-18 policy | `docs/security/vendors-and-dpa.md` |
| 8 | Adopt the breach procedure: fill in roles and regulator contacts | `docs/security/breach-procedure.md` |
| 9 | Legal text: privacy notice (with the sub-processor list), terms, cookie policy, SMS consent wording (Termii cannot receive STOP) | Counsel |
| 10 | Nigerian SMS sender-ID registration and Do-Not-Disturb routing with Termii; Twilio messaging service and number | Provider-side, days to weeks |
| 11 | Payment-record retention period | Set by law and the accountant; the code does not auto-delete them |

## 2. Built, tested, but not exercised against the real thing
- **Payments**: checkout, terms gate, webhooks (signature, idempotency, 429 flood guard) tested with fakes. No real provider call has been made. Per-country availability depends on keys you have not set.
- **Email (Brevo)**: adapter and webhook receipts tested against a fake HTTP layer.
- **SMS (Twilio, Termii)**: adapters, signed Twilio webhook (STOP, status) tested the same way. Termii's request format is from its public description and may need a small change on the first live message.
- **AI**: gateway, budgets, fallbacks, prompt-injection suite (28 cases at 100%, mutation-checked) run on a scripted fake. Output quality on the real model is only measurable with live evals (`evals.yml`, needs a key and a budget).
- **Sentry**: initialised only with a DSN, personal data scrubbed (tested); no event has reached a real project.
- **Rate limits**: tested on a real Postgres including 12 parallel hits; Upstash path tested against a fake. Fixed windows, and they fail open if the store errors.
- **Retention cron**: SQL tested on a real Postgres; Inngest has not run it. Check the Jobs page after the first night.
- **Security headers**: verified on `next dev` with curl. `next start` could not be run here (the real modules need a database), so check the headers on the first preview deployment, in particular that Turnstile still loads under the content security policy.
- **CI**: the new gitleaks, audit, Dependabot and Playwright jobs have not run on GitHub. Gitleaks config may need allowlist tuning.

## 3. Known defects and gaps
1. **Refused admin pages answer HTTP 200** (the refusal screen is shown, no content leaks, tested). A real 403 needs the permission check before the page streams; the clean fix uses an experimental Next feature. Low risk, but a scanner or monitoring will see 200.
2. **Claim after registering (guest chat to account)** was flagged by the strict browser run: login after a UI registration did not land once. Not investigated; the claim logic itself is unit-tested, the browser journey is not.
3. **Browser suite**: 195 pass on a strict run, 7 fail (the known defects above and the fake chat, each on both browsers, plus a load flake). 16 journeys are empty stubs (plan gating, checkout, reminder channels, chat to plan, admin catalog/steps/ingestion): the screens exist, the journeys are not written. A mobile `/programs` horizontal overflow of 49px showed once in four runs and is unconfirmed.
4. **Reminder types do not obey the per-type channel matrix**: the matrix is stored and shown; delivery uses the aggregate email/in-app choices.
5. **Portal vault**: no inbox notification to the student on an advisor reveal (history only), and no sweeper that records `expired` events.
6. **Chat kept longer "if saved to a plan"** is not modelled; transcripts simply age out after 12 months.
7. **Staging and production share one Supabase project** (decision D7).
8. **Rate limit coverage**: server actions cannot send HTTP 429; they return a `rate_limited` error with the wait. The document and ingestion action guards are one line each and not tested through the action itself.
9. **Content security policy keeps `'unsafe-inline'` for scripts**: a nonce policy would make every page dynamic and defeat Cache Components. The rest of the policy is tight.
10. **Next 16 security advisory banner**: `next build` and `next dev` print an advisory; decision D3 is to stay on 16.5.3. Revisit before launch.
11. **Dependency audit** has never been read: the new CI job will show the baseline on its first run.

## 4. Done during this stretch (for orientation)
Security headers, Sentry and a redacting logger, prompt-injection suite and a route-authorization inventory, shared rate limits, real SMS adapters, retention crons, a data export that actually downloads (it used a `data:` URL that browsers block) and now includes the student workspace records, vendor/DPA and breach drafts, CI scans and a strict browser job, backup runbook. Details per item: `docs/INTEGRATION_LOG.md` rounds 25 to 32.

## 5. Suggested order for the last week
1. Push, open the PR, let CI run all four jobs; fix the gitleaks and audit findings.
2. Preview deployment with real keys for Supabase (a copy, not live data), Brevo and one payment provider in test mode; walk the student and admin paths by hand.
3. Backup drill and PITR (section 1, item 4).
4. Real-model eval run with a budget; read the failures.
5. One test SMS each through Twilio and Termii; one test payment per provider; send a STOP.
6. Counsel's pass on the legal text and the DPA list; fill the breach contacts.
7. Go/no-go with the list in section 1 ticked.
