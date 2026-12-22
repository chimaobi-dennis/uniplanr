# Supabase database (project `uniplanar`)

Project id `yjzsuzbvvfseouzwtxxt`, region eu-north-1, Postgres 17. Schema v2 (81 tables, from branch `claude/schema-v2-43b958`) lives in a **separate Postgres schema named `uniplanr`**. The `public` schema is empty (see D1 in [DECISIONS.md](DECISIONS.md)) and nothing in this document touches it.

## Secrets: where they go

`DATABASE_URL` and `DIRECT_URL` belong only in `.env.local` (git-ignored) and in the Vercel project's environment variables. Never commit them, paste them into docs, tickets or chat, or put them in `.env.example` with real values. Get them from Supabase: Project, Connect.

| Variable | Use | Supabase string |
|---|---|---|
| `DATABASE_URL` | App at runtime, pooled | Transaction pooler, port 6543 |
| `DIRECT_URL` | `prisma migrate`, seed scripts | Direct connection (port 5432) or session pooler |

## How Prisma connects to the `uniplanr` schema

The v2 `prisma/schema.prisma` has no `@@schema` attributes and no `schemas = [...]` on the datasource. It does not need them: Prisma works against one schema at a time, picked by the connection.

- **App runtime (Prisma 7 + `@prisma/adapter-pg`)**: pass the schema to the adapter, not the URL. The adapter takes a second argument and sets `search_path` for every connection:

  ```ts
  import { PrismaPg } from "@prisma/adapter-pg";
  const adapter = new PrismaPg(
    { connectionString: process.env.DATABASE_URL },
    { schema: "uniplanr" },
  );
  const db = new PrismaClient({ adapter });
  ```

  Do not rely on `?schema=uniplanr` here: the `pg` driver ignores that query parameter, so queries would silently run against `public`.
- **`prisma migrate` / `prisma db pull` (schema engine, via `prisma.config.ts`)**: this does read `?schema=` from the URL. Append `?schema=uniplanr` to `DIRECT_URL` only. `prisma.config.ts` already uses `DIRECT_URL ?? DATABASE_URL`.
- **Pooler caveat**: on the transaction pooler (6543) add `pgbouncer=true` for the schema engine, or just use the direct/session string for anything that migrates.
- **Status**: the adapter `schema` option and the `?schema=` behaviour above come from what I know of Prisma 7 and `pg`, and were not run or checked against the installed packages. No connection string was available to this session. Smoke-test once with a one-line script (`db.role.count()` must return 8) before building on it.

### Baselining Prisma Migrate

The tables already exist, so Prisma must be told the two migrations are applied, otherwise `migrate deploy` tries to create everything again. From a machine that has `DIRECT_URL` (with `?schema=uniplanr`):

```bash
npx prisma migrate resolve --applied 20261222000000_init
npx prisma migrate resolve --applied 20261222000100_constraints
```

This creates `uniplanr._prisma_migrations`. The Supabase-side migration history is separate (below), and the SQL applied there is not byte-identical to the Prisma files (see Deviations), so after baselining, treat Prisma's `prisma/migrations` as the source of truth for future changes and apply them with `prisma migrate deploy`, not with the Supabase MCP.

## What was applied

Applied through the Supabase MCP `apply_migration` on 2026-12-22, in this order (visible in `supabase_migrations.schema_migrations`):

| # | Name | Contents |
|---|---|---|
| 1 | `uniplanr_init_types_tables` | `CREATE SCHEMA uniplanr`, 47 enums, 81 tables |
| 2 | `uniplanr_init_indexes` | 146 unique and plain indexes from the Prisma init migration |
| 3 | `uniplanr_init_foreign_keys` | 92 foreign keys |
| 4 | `uniplanr_constraints` | Hand-written constraints migration: partial unique indexes, CHECKs, append-only triggers, GIN/FTS indexes, RLS |
| 5 | `uniplanr_fk_covering_indexes` | 26 indexes on foreign-key columns, added after the performance advisor flagged them |

Source: `git show claude/schema-v2-43b958:prisma/migrations/20261222000000_init/migration.sql` and `.../20261222000100_constraints/migration.sql`. Migrations 1 to 3 are the init file split by statement type (so each call stays small) with comments and blank lines stripped; every statement is otherwise identical. Each started with `SET search_path = uniplanr;` and ended with `RESET search_path;`. No extension is needed (nothing uses `pg_trgm`, `citext` or `pgcrypto`), and no default calls a function outside `pg_catalog`.

### Deviations from the Prisma migration files

1. `CREATE SCHEMA IF NOT EXISTS "public"` (first line of init) was replaced by `CREATE SCHEMA uniplanr`.
2. The RLS loop in the constraints migration iterated `pg_tables WHERE schemaname = 'public'`. It now uses `'uniplanr'` and the format string is `ALTER TABLE uniplanr.%I ENABLE ROW LEVEL SECURITY`. Left as written it would have enabled RLS on whatever lived in `public`. The Prisma file in the repo still loops over `public`; fix it there too before using it on any other database that has other tables in `public`.
3. `forbid_update_delete()` was created as `uniplanr."forbid_update_delete"()` with `SET search_path = ''` and the four triggers call it schema-qualified. This clears the advisor warning `function_search_path_mutable`. The body is unchanged. **Follow-up for WS-A**: put the same `SET search_path = ''` in `prisma/migrations/*_constraints/migration.sql` so a fresh environment matches.
4. Migration 5 (covering FK indexes) exists only in Supabase. **Follow-up for WS-A**: add the same indexes to `schema.prisma` (`@@index`) so Prisma does not drift.

### Verification (2026-12-22)

- `uniplanr`: 81 tables, 81 with RLS enabled and no policies, 47 enums, 92 foreign keys, 4 triggers.
- The `public` schema is empty by design, so the original "row counts unchanged" check (programs 760, universities 10191, countries 195, user 3, student_profile 7) does not apply. Those tables were dropped before this work started (a migration named `drop_prototype_tables`, version 20261221234621, ran before the first `uniplanr_*` migration; D1 records the owner's approval).
- Security advisor, after the work: 81 INFO `rls_enabled_no_policy` (intended: all access goes through Prisma with a privileged role, never PostgREST). Three WARNs remain, none in `uniplanr`: `public.get_user_bigint_id` mutable search_path (leftover function in `public`, not touched), leaked-password protection off (Auth setting), Postgres patch available (platform upgrade).
- Performance advisor, before migration 5: 26 INFO `unindexed_foreign_keys` (fixed), 89 INFO `unused_index` (expected on an empty database; ignore until there is traffic).

### Data API exposure

RLS with no policies already blocks `anon` and `authenticated` on the Data API. To also stop PostgREST from listing the schema, leave `uniplanr` out of Project Settings, API, Exposed schemas (it is not exposed by default).

## Seed data (synthetic)

Inserted with `execute_sql`, idempotent (`ON CONFLICT DO NOTHING`, re-runnable), from `prisma/seed-data/data.ts` on the v2 branch. Counts after seeding:

| Table | Rows | Notes |
|---|---|---|
| `permission` | 24 | |
| `role` | 8 | student, advisor, support, content_editor, catalog_contributor, catalog_manager, admin, owner |
| `role_permission` | 62 | admin lacks `portal_access.reveal` and `billing.providers.edit`; owner lacks `portal_access.reveal` |
| `track` / `phase` | 4 / 13 | admission, scholarships, visa, pre_arrival |
| `plan` / `plan_price` | 3 / 4 | free, pro, premium; the SEK prices come straight from the seed file and are placeholders (D5) |
| `payment_provider_config` | 4 | stripe, paystack, flutterwave, remita; all `enabled = false`, no credentials |
| `ai_provider` / `ai_model` | 2 / 2 | `placeholder-small`, `placeholder-large`; env var names only, no keys |
| `setting` | 4 | |

Not seeded here: the five `example.test` users, countries, universities, programmes, scholarships, email rules and templates, AI routes and knowledge entries. Run `npx tsx prisma/seed.ts` against `DIRECT_URL` if you want them; it is idempotent too, but it needs the adapter `schema` option shown above.

## Do not

- Do not run `prisma migrate dev` or `migrate reset` against this database. `reset` drops the schema Prisma points at.
- Do not create objects in `public`. Everything the app owns is in `uniplanr`; `auth`, `storage` and `realtime` belong to Supabase.
