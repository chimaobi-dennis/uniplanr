-- Student workspace state that lived only in process memory: the activity timeline, the per-reminder channel choices, and the
-- history of portal-login sharing. None of these hold a secret. The shared login itself stays encrypted in portal_access.
CREATE TABLE "student_activity" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "actor_name" TEXT,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    CONSTRAINT "student_activity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "student_activity_actor_check" CHECK ("actor" IN ('student', 'advisor', 'system')),
    CONSTRAINT "student_activity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "student_activity_user_id_at_idx" ON "student_activity"("user_id", "at" DESC);

CREATE TABLE "reminder_channel_pref" (
    "user_id" UUID NOT NULL,
    "reminder_type" TEXT NOT NULL,
    "email" BOOLEAN NOT NULL DEFAULT true,
    "in_app" BOOLEAN NOT NULL DEFAULT true,
    "sms" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reminder_channel_pref_pkey" PRIMARY KEY ("user_id", "reminder_type"),
    CONSTRAINT "reminder_channel_pref_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "portal_share_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "guide_id" UUID,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "by_role" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ,
    "consent_version" TEXT,
    CONSTRAINT "portal_share_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "portal_share_event_action_check" CHECK ("action" IN ('shared', 'revoked', 'expired', 'revealed_by_advisor')),
    CONSTRAINT "portal_share_event_by_role_check" CHECK ("by_role" IN ('student', 'advisor', 'system')),
    CONSTRAINT "portal_share_event_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "portal_share_event_user_id_at_idx" ON "portal_share_event"("user_id", "at" DESC);
