-- Constraints Prisma cannot express. Hand-written; keep in sync with prisma/README.md.

-- One active student profile per user (history kept as inactive versions).
CREATE UNIQUE INDEX "student_profile_one_active" ON "student_profile" ("user_id") WHERE "is_active";

-- One active advisor assignment per student.
CREATE UNIQUE INDEX "advisor_assignment_one_active" ON "advisor_assignment" ("student_id") WHERE "status" = 'active';

-- One active portal-access record per student and guide (revoke before re-sharing).
CREATE UNIQUE INDEX "portal_access_one_live" ON "portal_access" ("student_id", COALESCE("guide_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "revoked_at" IS NULL;

-- One accepted programme per guide.
CREATE UNIQUE INDEX "guide_programme_one_accepted" ON "guide_programme" ("guide_id") WHERE "accepted";

-- Saved programme and guest ownership: exactly one owner.
ALTER TABLE "saved_program" ADD CONSTRAINT "saved_program_one_owner" CHECK (("user_id" IS NOT NULL)::int + ("guest_session_id" IS NOT NULL)::int = 1);

-- A document project targets exactly one of programme edition / scholarship edition, matching target_type.
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_target" CHECK (
  ("target_type" = 'program_edition' AND "program_edition_id" IS NOT NULL AND "scholarship_edition_id" IS NULL) OR
  ("target_type" = 'scholarship_edition' AND "scholarship_edition_id" IS NOT NULL AND "program_edition_id" IS NULL)
);

-- A guide step belongs to at most one of programme / scholarship.
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_one_subject" CHECK ("guide_programme_id" IS NULL OR "guide_scholarship_id" IS NULL);

-- A delivery belongs to a notification or a reminder (or is a templated email with neither).
ALTER TABLE "notification_delivery" ADD CONSTRAINT "delivery_single_parent" CHECK ("notification_id" IS NULL OR "reminder_id" IS NULL);

-- Coupon sanity: exactly one discount kind.
ALTER TABLE "coupon" ADD CONSTRAINT "coupon_one_discount" CHECK (("percent_off" IS NOT NULL)::int + ("amount_off_minor" IS NOT NULL)::int = 1);
ALTER TABLE "coupon" ADD CONSTRAINT "coupon_percent_range" CHECK ("percent_off" IS NULL OR "percent_off" BETWEEN 1 AND 100);

-- Money and ranges.
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_amounts" CHECK ("amount_minor" >= 0 AND "discount_minor" >= 0 AND "refunded_minor" >= 0 AND "refunded_minor" <= "amount_minor");
ALTER TABLE "guide_programme" ADD CONSTRAINT "guide_programme_rank_positive" CHECK ("rank" >= 1);
ALTER TABLE "program_edition" ADD CONSTRAINT "edition_year_range" CHECK ("academic_year" BETWEEN 2000 AND 2100);
ALTER TABLE "program_edition" ADD CONSTRAINT "edition_deadline_order" CHECK ("application_opens_at" IS NULL OR "application_deadline" IS NULL OR "application_opens_at" <= "application_deadline");
ALTER TABLE "portal_access" ADD CONSTRAINT "portal_access_expiry_future" CHECK ("expires_at" > "created_at");
ALTER TABLE "ai_route_version" ADD CONSTRAINT "route_canary_range" CHECK ("canary_percent" IS NULL OR "canary_percent" BETWEEN 0 AND 100);

-- Only one active version per AI route.
CREATE UNIQUE INDEX "ai_route_version_one_active" ON "ai_route_version" ("route_id") WHERE "status" = 'active';

-- Only one active portal URL template version per (system, kind).
CREATE UNIQUE INDEX "portal_url_template_one_active" ON "portal_url_template" ("system", "kind") WHERE "active";

-- Only one active payment-provider config per (provider, mode) is already enforced by UNIQUE; a live mode needs credentials to be enabled.
ALTER TABLE "payment_provider_config" ADD CONSTRAINT "provider_enabled_needs_credentials" CHECK (NOT "enabled" OR "credentials_ciphertext" IS NOT NULL);

-- Encrypted blobs always carry a key id.
ALTER TABLE "payment_provider_config" ADD CONSTRAINT "provider_blob_has_key" CHECK ("credentials_ciphertext" IS NULL OR "key_id" IS NOT NULL);
ALTER TABLE "ai_provider" ADD CONSTRAINT "ai_provider_blob_has_key" CHECK ("credential_ciphertext" IS NULL OR "key_id" IS NOT NULL);
ALTER TABLE "app_user" ADD CONSTRAINT "user_2fa_has_key" CHECK ("two_factor_secret_ciphertext" IS NULL OR "two_factor_key_id" IS NOT NULL);

-- Case-insensitive unique email.
CREATE UNIQUE INDEX "app_user_email_lower" ON "app_user" (lower("email"));

-- Append-only tables: block UPDATE and DELETE (audit log, consent log, document slot ledger).
CREATE FUNCTION "forbid_update_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "audit_log_append_only" BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "forbid_update_delete"();
CREATE TRIGGER "consent_log_append_only" BEFORE UPDATE OR DELETE ON "consent_log" FOR EACH ROW EXECUTE FUNCTION "forbid_update_delete"();
CREATE TRIGGER "document_slot_ledger_append_only" BEFORE UPDATE OR DELETE ON "document_slot_ledger" FOR EACH ROW EXECUTE FUNCTION "forbid_update_delete"();
CREATE TRIGGER "step_template_version_immutable" BEFORE UPDATE ON "step_template_version" FOR EACH ROW EXECUTE FUNCTION "forbid_update_delete"();

-- Search and JSON indexes.
CREATE INDEX "knowledge_entry_fts" ON "knowledge_entry" USING GIN (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("body", '')));
CREATE INDEX "knowledge_entry_applies_to" ON "knowledge_entry" USING GIN ("applies_to");
CREATE INDEX "program_name_fts" ON "program" USING GIN (to_tsvector('simple', "name"));
CREATE INDEX "program_fields_gin" ON "program" USING GIN ("fields");
CREATE INDEX "program_edition_requirements_gin" ON "program_edition" USING GIN ("requirements" jsonb_path_ops);
CREATE INDEX "scholarship_edition_eligibility_gin" ON "scholarship_edition" USING GIN ("eligibility" jsonb_path_ops);

-- Row-level security: enabled with no policies on tables that must never be reached through the Supabase
-- Data API (PostgREST). The app connects with a privileged role through Prisma; see prisma/README.md.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '\_prisma%' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- Documents: a share grant covers exactly one of project / file; versions are immutable.
ALTER TABLE "share_grant" ADD CONSTRAINT "share_grant_one_subject" CHECK (("project_id" IS NOT NULL)::int + ("file_id" IS NOT NULL)::int = 1);
CREATE TRIGGER "document_version_immutable" BEFORE UPDATE ON "document_version" FOR EACH ROW EXECUTE FUNCTION "forbid_update_delete"();
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_target_pair" CHECK (("target_type" IS NULL) = ("target_id" IS NULL));
