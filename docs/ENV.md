# Environment variables

Names only: values live in `.env.local` (git-ignored) and the Vercel project settings, never in the repo. Validation is in `src/env.ts`; the composition root (`src/server/config.ts`) reads the same names straight from the environment so it can report problems instead of crashing at import.

**Production-required** = `src/server/config.ts` refuses to start (and `/api/health` returns 503) without it when `APP_ENV=production` (or `NODE_ENV=production` with no `APP_ENV`). The guard is skipped during `next build` (`NEXT_PHASE=phase-production-build`) and when `SKIP_ENV_VALIDATION=1`.

## Mode and environment

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `APP_ENV` | composition root | recommended | `production` \| `staging` \| `development` \| `test`. Staging deployments set `staging` so they may run fakes (Vercel previews build with `NODE_ENV=production`). Unset: derived from `NODE_ENV`. |
| `NODE_ENV` | everything | set by Next | |
| `MODULE_ALL` | all | must not be `fake` | `fake`\|`real` default for modules without their own switch. |
| `MODULE_ACCOUNTS`, `MODULE_CATALOG`, `MODULE_INGESTION`, `MODULE_MATCHING`, `MODULE_GUIDES`, `MODULE_CHAT`, `MODULE_DOCUMENTS`, `MODULE_NOTIFICATIONS`, `MODULE_BILLING`, `MODULE_KNOWLEDGE`, `MODULE_ADMIN`, `MODULE_AI` | the named module | all must resolve to `real` | Default: `fake` outside production, `real` in production. Any `fake` in production = start-up failure. |
| `MODULE_FAKE_NOW` | fakes, job clock | must be unset | Fixed clock for tests. |
| `SKIP_ENV_VALIDATION` | CI, `npm run check` | no | Lets build run without secrets. |
| `E2E_AUTH` | accounts, e2e | must be unset/false | Test-only sign-in shortcut. |
| `ADMIN_DEV_ROLE` | admin (dev only) | must be unset | Dev sign-in when accounts is fake. |

## Database

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `DATABASE_URL` | every real module, composition root | **yes** | Pooled (Supabase transaction pooler, port 6543). Unset = in-memory repositories (dev only). Schema `uniplanr` is selected by the adapter, not the URL (docs/supabase.md). |
| `DATABASE_POOL_MAX` | composition root | no | Max connections the Prisma pool opens (default: the driver default, 10). Use 1 against a single-connection test server (PGlite). |
| `DIRECT_URL` | `prisma migrate`, seed | migrations only | Direct/session string with `?schema=uniplanr`. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | file storage (documents), optional | if storage is used | Server only. |

## Auth and accounts

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `AUTH_SECRET` | accounts | **yes** (>= 32 chars) | |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | accounts | optional | Google sign-in. |
| `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (alias `TURNSTILE_SITE_KEY`) | accounts | recommended | Bot check on register/login. |
| `APP_URL`, `NEXT_PUBLIC_APP_URL` | accounts, notifications, redirects | **yes** | Absolute origin. |

## AI

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | ai | one of the two, unless `AI_DISABLED=true` | Referenced by env name in the DB registry. |
| `OPENROUTER_API_KEY` | ai | see above | |
| `AI_DISABLED` | ai | optional | `true` = templates only (kill switch). |

## Billing and payments

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `CRYPTO_MASTER_KEY` | billing (provider keys), admin vault | **yes** | base64, 32 bytes. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | billing, `/api/webhooks/stripe` | when Stripe is enabled | Env wins over admin-entered keys. |
| `PAYSTACK_SECRET_KEY` | billing, `/api/webhooks/paystack` | when enabled | Signature uses the secret key. |
| `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH` | billing, `/api/webhooks/flutterwave` | when enabled | |
| `REMITA_MERCHANT_ID`, `REMITA_API_KEY` | billing, `/api/webhooks/remita` | when enabled | Adapter is a skeleton (WS-L). |

## Email and SMS

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `BREVO_API_KEY` | notifications | **yes** when notifications is real | |
| `BREVO_WEBHOOK_SECRET` | `/api/webhooks/brevo` | **yes** to accept delivery events | Configure the Brevo webhook with header `Authorization: Bearer <value>`. Without it the route returns 503. |
| `SMS_PROVIDER` (`twilio`\|`vonage`\|`none`), `SMS_API_KEY` | notifications | for SMS (paid plans) | |

## Background jobs (Inngest)

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` | `/api/inngest`, jobs | **yes** | Locally the Inngest dev server needs none. |
| `JOB_INGEST_RUN_COST_CAP_MICRO_USD` | roll-forward, refresh | optional (default 2,000,000 = $2) | Cap per ingestion run, passed as `costCapMicroUsd`. |
| `JOB_INGEST_INVOCATION_COST_CAP_MICRO_USD` | same | optional (10,000,000) | Cap per scheduled invocation across runs. |
| `JOB_REMINDER_HORIZON_DAYS` | deadline scan | optional (35) | |
| `JOB_DOCUMENT_RETENTION_DAYS` | document purge | optional (30) | |
| `JOB_AI_DAILY_COST_ALERT_MICRO_USD` | budget rollup | optional (0 = off) | |
| `JOB_LINK_CHECK_CONCURRENCY`, `JOB_LINK_CHECK_BATCH` | link health | optional (5, 200) | |

## Observability

| Variable | Needed by | Production | Notes |
|---|---|---|---|
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN` | app | recommended | Error reporting is off unless the DSN is set; events are scrubbed of personal data. The auth token is only for source-map upload, which is not wired. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM`) | app | optional | Real SMS everywhere except Nigeria when Termii is set. Point the messaging service's inbound URL and status callback at `APP_URL/api/webhooks/twilio`; STOP replies arrive there. |
| `TERMII_API_KEY`, `TERMII_SENDER_ID`, `TERMII_CHANNEL` | app | optional | Real SMS for Nigeria (`generic` or `dnd`). Termii does not deliver replies, so opt-out there is in-app only. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | app | optional | Shared rate-limit store. Without both, limits use the database table `rate_limit_bucket`. |
| `LOG_LEVEL` | app | optional | `debug`, `info` (default), `warn`, `error`. |
| `NEXT_PUBLIC_POSTHOG_KEY` | analytics | optional | |
| `VERCEL_GIT_COMMIT_SHA` | `/api/health` | set by Vercel | Shown as a 7-character commit id in the full report (staff session with `system.read` only). |

## Function region (performance)

`vercel.json` pins Vercel Functions to `arn1` (Stockholm), next to the Supabase project in `eu-north-1`. Without it functions default to US East and every database query pays a transatlantic round trip (`/api/health` showed about 560 ms). The owner may need to confirm **Settings, Functions, Function Region** in the Vercel project: a region set in the dashboard can override `vercel.json` on some plans.
