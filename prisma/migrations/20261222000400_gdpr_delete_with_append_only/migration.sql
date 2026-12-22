-- GDPR delete vs append-only tables.
--
-- consent_log.user_id is ON DELETE SET NULL; that cascade is an UPDATE and was blocked by the append-only trigger.
-- Allow exactly the anonymising update (user_id set to NULL, nothing else changed); block DELETE and every other UPDATE.
CREATE OR REPLACE FUNCTION "consent_log_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."user_id" IS NOT NULL AND NEW."user_id" IS NULL
     AND (to_jsonb(NEW) - 'user_id') = (to_jsonb(OLD) - 'user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
DROP TRIGGER "consent_log_append_only" ON "consent_log";
CREATE TRIGGER "consent_log_append_only" BEFORE UPDATE OR DELETE ON "consent_log" FOR EACH ROW EXECUTE FUNCTION "consent_log_guard"();

-- document_slot_ledger.user_id is ON DELETE CASCADE; that cascade is a DELETE and was blocked too.
-- Allow a DELETE only when the owning user row is already gone (i.e. the cascade); direct deletes stay blocked.
CREATE OR REPLACE FUNCTION "document_slot_ledger_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "app_user" WHERE "id" = OLD."user_id") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
DROP TRIGGER "document_slot_ledger_append_only" ON "document_slot_ledger";
CREATE TRIGGER "document_slot_ledger_append_only" BEFORE UPDATE OR DELETE ON "document_slot_ledger" FOR EACH ROW EXECUTE FUNCTION "document_slot_ledger_guard"();
-- audit_log has no foreign keys (actor_id and impersonator_id are plain uuids), so user deletion never touches it.
