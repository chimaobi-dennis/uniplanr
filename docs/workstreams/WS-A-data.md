# WS-A Data, schema v2 and ETL

**Mission:** a clean, typed data model and a trustworthy migration from legacy MySQL.

**Owns:** `prisma/**`, `src/modules/*/repo/**` (repositories only), `scripts/etl/**`, `prisma/seed.ts`.

**Consumes:** `src/contracts/**`. **Provides:** Prisma client, repositories per module (`catalog`, `guides`, `accounts`, …), seed data, ETL CLI.

**Deliverables**
1. Schema v2 (~30 tables, see REBUILD_PLAN §5). **Programme identity vs edition:** `program` (stable) and `program_edition` (per admission round: `program_code`, academic year, intake term, public status `expected|open|closed|archived`, review status `draft|in_review|published`, deadlines, fees, typed requirements, sources), `program_code_history`; student guides and saved programmes reference an **edition**. `admission_period` (portal period id, portal code, term, status, round dates), `portal_url_template` config, `scholarship`/`scholarship_edition`/`scholarship_program_link` (scope, source, page, review status), `scholarship_source`, `scholarship_requirement` (typed record per edition; `application_mode`, apply URL, documents, essay prompts, references, criteria, deadlines, award; `document_project.target_type = program_edition | scholarship_edition`), `portal_click` (edition, user, time; no personal data in URLs). Also RBAC tables (`role`, `permission`, `user_role`), append-only `audit_log`, `ai_*` registry tables, `coupon`, `email_template`, `email_rule` with typed requirements (degree level, accepted fields, min grade + scale, language tests + minimums, prerequisite credits, documents, selection criteria), intakes and deadlines, provenance (`program_source` with content hash and fetched_at), audit log, **scholarships** (with typed eligibility rules and sources), **plans/subscriptions/usage records/document-slot ledger/advisor assignments**, `program_document_requirement` (type, required, word/page limit, format, instructions, AI-assistance policy, source_url), `document_project` (student, programme, type, status), `phone_number` (verified_at, sms_consent, opted_out_at, country), `reminder` and `notification_delivery` (channel, status, provider cost, fallback_of) (pricing config is data).
2. Move the old mirror schema to `prisma/legacy.prisma` (read-only, for ETL).
3. Migrations, seed (synthetic universities/programmes), RLS or app-level access rules documented.
4. ETL: legacy → v2 (each legacy programme row becomes a programme + one edition; group by university + normalised name + level to collapse legacy duplicates created by yearly code changes, flagging uncertain groupings for admin review) for users (keep bcrypt hashes), universities, programmes (parse JSON/text requirements into typed form, flag unparseable ones), applications → guides, documents metadata. Idempotent, resumable, with row-count and checksum report and a quarantine table for rejects.

**Steps and payments tables:** `track`, `phase`, `step_template` (blocks JSONB, rules JSONB, scope, version, status), `step_template_version`, `guide_step` (template version snapshot, answers, due date, state), `payment_provider_config` (provider, mode, enabled, routing, **encrypted credential blob + key id**, never plaintext), `payment_order`, `payment_event`.

**Legacy parity (see `docs/LEGACY_PARITY.md` §B–C):** `guide_programme` (rank, outcome, accepted), `thread`/`thread_message`, `document_type`, `city`, university `university_code`/`partnership`, programme late-application window and tuition fields, deadlines as instant + IANA time zone. **ETL maps all legacy enums** (programme/application/payment/user statuses, `track`, `payment_id`, `role`/`isAdmin`/`adminAccess`), reconciles SI data stored three ways into `scholarship_program_link`, honours unexpired paid entitlements and converts credits, migrates in-flight Premium cases (their portal logins go only into the encrypted `portal_access` vault with student notification), ignores legacy credits, and **never migrates** other portal logins, API keys or debug data.

**Blocker:** needs a schema-only `mysqldump --no-data` and, later, a data export from the owner. Until then, work from `prisma/legacy.prisma` and flag inferred columns.

**Targets:** migrations apply on a blank DB and on staging; seed loads in < 30 s; ETL dry run on a dump reports 100% rows accounted for (migrated + quarantined); legacy portal logins are imported only for in-flight cases, encrypted into `portal_access`; all others purged; legacy credits ignored.

**Out of scope:** UI, business rules (those live in modules).
