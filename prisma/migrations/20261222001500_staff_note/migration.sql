-- Staff notes about a user (advisor plan notes, support notes on the user page) get their own table.
-- They used to live only inside audit_log rows, which the retention job removes after 24 months and which cannot be edited or removed.
-- Additive only: no audit_log row is changed or removed here.
CREATE TABLE "staff_note" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_user_id" UUID NOT NULL,
    "author_id" UUID,
    "author_ref" TEXT,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,
    CONSTRAINT "staff_note_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_note_kind_check" CHECK ("kind" IN ('plan', 'user')),
    CONSTRAINT "staff_note_subject_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "staff_note_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "staff_note_subject_user_id_kind_created_at_idx" ON "staff_note"("subject_user_id", "kind", "created_at");

-- Server-side only: no client role may read or write it.
ALTER TABLE "staff_note" ENABLE ROW LEVEL SECURITY;

-- Backfill from the audit log, one statement per kind. The note's time is kept. Rows are skipped when the user they are about
-- no longer exists or the text is empty. "author_ref" keeps an author that is not a user row (for example "owner-env").
-- Each statement is safe to run again: a note already copied (same user, kind, time and text) is not copied twice.
INSERT INTO "staff_note" ("subject_user_id", "author_id", "author_ref", "kind", "body", "created_at", "updated_at")
SELECT u."id", au."id", CASE WHEN au."id" IS NULL THEN COALESCE(a."actor_ref", a."actor_id"::text) END, 'plan', a."after"->>'body', a."created_at", a."created_at"
FROM "audit_log" a
JOIN "app_user" u ON u."id"::text = a."target_id"
LEFT JOIN "app_user" au ON au."id" = a."actor_id"
WHERE a."action" = 'advisors.plan_note.add' AND btrim(COALESCE(a."after"->>'body', '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "staff_note" s WHERE s."subject_user_id" = u."id" AND s."kind" = 'plan' AND s."created_at" = a."created_at" AND s."body" = a."after"->>'body')
ORDER BY a."id";

INSERT INTO "staff_note" ("subject_user_id", "author_id", "author_ref", "kind", "body", "created_at", "updated_at")
SELECT u."id", au."id", CASE WHEN au."id" IS NULL THEN COALESCE(a."actor_ref", a."actor_id"::text) END, 'user', a."after"->>'body', a."created_at", a."created_at"
FROM "audit_log" a
JOIN "app_user" u ON u."id"::text = a."target_id"
LEFT JOIN "app_user" au ON au."id" = a."actor_id"
WHERE a."action" = 'users.note.add' AND btrim(COALESCE(a."after"->>'body', '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "staff_note" s WHERE s."subject_user_id" = u."id" AND s."kind" = 'user' AND s."created_at" = a."created_at" AND s."body" = a."after"->>'body')
ORDER BY a."id";
