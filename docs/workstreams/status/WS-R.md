# WS-R composition: status

Branch `claude/composition-bb5e4f` (merged `ws-0/foundations` for the module skeleton; dep added: `inngest`). Not pushed.

## Done
- `src/server/container.ts`: `createContainer()` / `getContainer()` resolve all 12 modules by `MODULE_<NAME>` (fake|real), call each real module's `configure<Name>(deps: ModuleDeps)` in dependency order (billing, ai, knowledge, catalog, matching, guides, ingestion, notifications, documents, chat, admin, accounts), then wire accounts <- admin (`setPermissionChecker(can)`, `setAuditWriter(audit.record)`) and `registerParticipant` for any module exporting `getDataParticipant()`. Catalog writes emit `edition.published|changed` -> catalogue cache revalidation (`revalidateTag("catalog"|edition:id|program:slug)`).
- `src/server/config.ts`: mode resolution, `APP_ENV`, production guard (`CompositionError` listing every fake module, missing secrets, E2E flag, in-memory persistence). Skipped in `next build`, staging, dev.
- `src/server/db.ts`: lazy Prisma client with `new PrismaPg({connectionString},{schema:"uniplanr"})`; memory mode when `DATABASE_URL` is unset; `ping()` reports reachability and that `uniplanr.role` exists, no driver messages.
- `src/inngest/**`: 7 functions (deadline scan every 15 min, roll-forward daily, ingestion refresh weekly with per-run and per-invocation cost caps, document purge, link health, budget rollup, scholarship expiry), pure cores in `jobs.ts` behind `JobPorts`; each has an on-demand event `uniplanr/jobs.<id>`. Route `/api/inngest`.
- `/api/webhooks/{stripe,paystack,flutterwave,remita,brevo}` (raw body, 1 MB cap, per-instance replay memo; verification and durable idempotency are billing's) and `/api/health` (`src/server/health.ts`).
- `docs/ENV.md`. Tests: 43 (container resolution, prod guard, wiring order, db, jobs, webhooks, health). `eslint` clean; `tsc` clean apart from the typegen-only `LayoutProps` error.

## Not done / caveats
- Nothing real is persistent yet: every real module is in-memory until its owner adds `configure<Name>(deps)` using `deps.db` (Prisma, schema `uniplanr`). Until then the container lists them in `memoryBacked`, `/api/health` says `degraded`, and production start-up is refused. That is intended.
- Hooks I probe but no module exports yet: `tick(now)` on notifications API, `listDeadlinesBetween(from,to)` on guides API, `purgeDeleted(olderThan)` on documents, `dailyUsage/saveRollup` on billing, `archiveScholarshipEdition(id)` on catalog, `handleWebhook(provider,{headers,rawBody})` on the billing index, `applyReceipts(receipts)` on the notifications index. Absent => the job returns `skipped` (or webhook 503 in real mode).
- Mailer/SMS for accounts: `deps.mailer` / `deps.sms` are logging stubs that throw in production; notifications must supply real adapters.
- Not run: `npm run build` against real services; no Supabase connection used.

## Asks
- Every module owner: export `configure<Name>(deps: ModuleDeps)` (type in `src/server/ports.ts`) choosing Prisma repos when `deps.db` is non-null; register AI handlers there with `deps.aiRun`/`ai.registerHandler`.
- WS-0: add `APP_ENV`, `BREVO_WEBHOOK_SECRET`, `JOB_*` to `src/env.ts`/`.env.example`; ESLint allow `src/server`, `src/inngest` to import `@/generated/prisma/client` only in `src/server/db.ts`.
- WS-H: `(catalog)/_lib/revalidate.ts` can stay; the container revalidates the same tags on `edition.published`.
