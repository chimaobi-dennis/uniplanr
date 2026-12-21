# WS-A status (branch claude/schema-v2-43b958)

**Done**
- Legacy mirror moved to `prisma/legacy/schema.prisma` (output `src/generated/legacy`); both schemas validate and generate.
- Schema v2: 83 models, constraints migration, RLS-on, append-only triggers. Migrations apply and the seed runs twice cleanly on PGlite (real Postgres engine). Not run on Supabase.
- Seed (`prisma/seed.ts`): synthetic data, four default tracks, roles/permissions, plans, AI registry placeholders, disabled payment providers.
- ETL skeleton + enum mapping + redaction + tests (`scripts/etl`); dry-run CLI; `apply` not implemented (needs dump).
- `npm run typecheck`, `npx eslint prisma scripts`, `npx vitest run` pass (40 tests).

**Next**
- Reconcile JSON shapes/enums with `src/contracts` once merged (checked vocabularies from ws-0 commit fa2e28b: step scope, link health, source kinds, plan interval).
- ETL: remaining steps and the Prisma sink once the schema-only mysqldump and data export exist.

**Blocked**
- Real MySQL dump (schema-only, then data) for ETL `apply`.

**Asks**
- WS-0 (`package.json`): scripts `"prisma:generate:legacy": "prisma generate --schema prisma/legacy/schema.prisma"`, `"db:seed": "tsx prisma/seed.ts"`, `"etl": "tsx scripts/etl/cli.ts"`; consider `"postinstall": "prisma generate && prisma generate --schema prisma/legacy/schema.prisma"` only if ETL code needs the legacy client (current ETL does not).
- No new dependencies added.
