# Backup and restore runbook (Supabase)

Status: **draft, not yet rehearsed.** Written from the repo and Supabase's documented behaviour; nothing here has been run against the real project, and the plan tier, backup settings and PITR add-on have **not been checked**. The first job on this page is to check them (section 1) and then do the drill (section 6) before launch.

## What we hold, and where
| Data | Lives in | Covered by database backups? |
|---|---|---|
| Everything relational (accounts, profiles, chats, plans, billing state, audit log, job claims) | Postgres schema `uniplanr` in the Supabase project (region eu-north-1, Stockholm, which is in the EU; see `docs/supabase.md`) | Yes |
| Uploaded documents (CVs, transcripts, passports) | Supabase Storage bucket `documents` (private) | **No.** Supabase database backups and PITR do not include the files in Storage, only the table rows that point to them |
| Provider keys, portal-vault entries | Encrypted columns in Postgres | Yes, but unreadable without `CRYPTO_MASTER_KEY` |
| `CRYPTO_MASTER_KEY`, `AUTH_SECRET`, API keys | Vercel project settings (and the owner's password manager) | No. **If `CRYPTO_MASTER_KEY` is lost, every encrypted value is lost with it, backups included** |
| Code, migrations | Git | n/a |
| Rate-limit counters, caches | Same database, disposable | Not worth restoring |

Staging and production currently share one Supabase project (decision D7 in `docs/DECISIONS.md`). That makes a restore riskier: a restore of that project rewinds staging and production together. Splitting them before launch is the safest improvement on this page.

The `public` schema of the same project holds other tables from the older app. A project-level restore also rewinds those.

## 1. Check first (owner, in the Supabase dashboard)
1. **Plan**: automatic daily backups and PITR are paid-plan features. The free tier has no restorable backups. Confirm the plan.
2. **Backups** (Database, Backups): note the retention (days) and the latest backup time.
3. **Point-in-time recovery**: enable the PITR add-on if it is off. It gives restore to any second inside the window (7 days by default; longer costs more) and requires a compute size that supports it. Without PITR the best you can restore is last night's backup, so up to 24 hours of sign-ups, plans and payments state would be lost.
4. **Region**: confirm eu-north-1 for the database and that the bucket is in the same project.
5. Write the answers below, with the date:
   - Plan: ____   Backup retention: ____ days   PITR on: ____ (window ____ days)   Verified on: ____

## 2. Targets (proposed, owner to accept)
- Recovery point objective: 5 minutes with PITR on, 24 hours without.
- Recovery time objective: 2 hours for a database restore, plus the time to re-point the app.
- Accepting those costs money (PITR), so decide it deliberately.

## 3. Independent copies (do not rely on one vendor's backup only)
- **Weekly logical dump to storage you control**, encrypted, in an EU location: `pg_dump --schema=uniplanr --format=custom` using the direct connection string (`DIRECT_URL`), from a CI schedule or a small VM, never from a laptop with the secret in shell history. Keep four weeks. Test that a dump restores (section 6).
- **Storage bucket copy**: a nightly sync of the `documents` bucket to a second bucket or object store in the EU (Supabase Storage is S3 compatible). Documents are personal data: the copy follows the same retention and deletion rules (a deleted account's files must also disappear from the copy within the 30-day window).
- **Keys**: keep `CRYPTO_MASTER_KEY`, `AUTH_SECRET` and the payment provider webhook secrets in the owner's password manager, in a second place that is not Vercel. Without them a restored database cannot be decrypted or signed into.
- Deleted users: backups age out (the longest backup holds a deleted user for up to the retention window). Say so in the privacy notice. If a backup is restored, re-run the deletions made since (the audit log records `users.delete` ids, which is why it keeps ids only).

## 4. Restore: the database
Pick the smallest tool that fixes the problem.

**A. One table or a few rows were damaged or deleted (most likely case).** Do not rewind the project.
1. In the Supabase dashboard, restore a backup or a PITR point **into a new project** (or a branch), not over production.
2. From the restored copy, `pg_dump --data-only --table=uniplanr.<table>` the affected rows, review them, then insert them into production inside a transaction.
3. Record what was restored and why.

**B. The database is lost or badly corrupted.**
1. Put the site in maintenance mode if the app is still up (admin, System, Maintenance), or pause the Vercel deployment's traffic. Stop Inngest functions (otherwise reminders and retention run against a half-restored database).
2. Dashboard, Database, Backups: choose the PITR timestamp (just before the incident) or the latest daily backup. Restoring replaces the project's data and takes the project offline for the duration; the time grows with database size.
3. When it is back: check `GET /api/health` (200; signed in as an admin it also lists database reachability and module modes), then run `npx prisma migrate status` against `DIRECT_URL`. If the restore point is older than the latest migration, apply the missing ones with `npx prisma migrate deploy`. The newest migrations are `rate_limit` (20261222001300) and `retention` (20261222001400); check the list in `prisma/migrations`.
4. Re-apply anything the restore dropped: deletions requested after the restore point (see the audit log and support tickets), payments made after it (reconcile with each provider's dashboard; webhooks that were missed can be replayed from the provider side, and the handler is idempotent).
5. Re-enable Inngest, lift maintenance, watch error reports (Sentry) and the admin Jobs page for an hour.

**C. Bad migration or bad deploy.** Roll the code back in Vercel first (instant). Only restore data if the migration changed data. Never edit an applied migration: add a new one.

**D. Leaked credentials, not data loss.** See `docs/security/breach-procedure.md`; rotate keys, do not restore.

## 5. Restore: documents
Supabase has no versioning for Storage by default. Restore from the nightly bucket copy (section 3), copying objects back under the same keys; the `document_file` rows hold the keys. A file whose row exists but whose object is missing shows as an error to the student: list those with a query and ask the owner whether to notify the students.

## 6. Drill (before launch, then every quarter)
1. Restore the latest backup or a PITR point **into a new throwaway project** (not production).
2. Point a local or preview deployment at it (`DATABASE_URL`, `DIRECT_URL`), run `npx prisma migrate status`, `GET /api/health`, sign in as a test user, open a plan and a chat.
3. Restore one weekly dump into an empty database the same way.
4. Time each step and write the actual recovery time below. Delete the throwaway project, including its data.

| Date | Source | Result | Time taken | Who |
|---|---|---|---|---|
| | | | | |

## 7. Monitoring
- Alert if the newest backup is older than 26 hours (Supabase dashboard notifications, or a scheduled check of the weekly dump's age).
- The `data-retention` cron and the `job_run` table show job health on the admin Jobs page; a restore should be followed by checking it.
- `/api/health` returns 503 when required modules are not real or the database is unreachable: point an uptime monitor at it.
