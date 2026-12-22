-- Retention: audit log rows may be deleted once they are older than 24 months, and only then.
-- Everything else about the audit log stays append-only: no UPDATE ever, no DELETE of a row younger than 24 months.
CREATE OR REPLACE FUNCTION "audit_log_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD."created_at" < now() - interval '24 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
DROP TRIGGER "audit_log_append_only" ON "audit_log";
CREATE TRIGGER "audit_log_append_only" BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "audit_log_guard"();

-- Supporting indexes so the daily purge does not scan whole tables.
CREATE INDEX IF NOT EXISTS "conversation_last_message_at_idx" ON "conversation" ("last_message_at");
CREATE INDEX IF NOT EXISTS "conversation_created_at_idx" ON "conversation" ("created_at");
CREATE INDEX IF NOT EXISTS "guest_session_created_at_idx" ON "guest_session" ("created_at");
