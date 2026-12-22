-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'inactive', 'suspended', 'pending');

-- CreateEnum
CREATE TYPE "degree_level" AS ENUM ('bachelor', 'master', 'doctoral', 'other');

-- CreateEnum
CREATE TYPE "intake_term" AS ENUM ('autumn', 'spring', 'summer', 'other');

-- CreateEnum
CREATE TYPE "edition_status" AS ENUM ('expected', 'open', 'closed', 'archived');

-- CreateEnum
CREATE TYPE "review_status" AS ENUM ('draft', 'in_review', 'published');

-- CreateEnum
CREATE TYPE "period_status" AS ENUM ('upcoming', 'open', 'closed');

-- CreateEnum
CREATE TYPE "source_kind" AS ENUM ('admissions_portal', 'university_page', 'si_pdf', 'scholarship_page', 'scholarship_guideline', 'csv', 'manual', 'other');

-- CreateEnum
CREATE TYPE "link_health" AS ENUM ('unchecked', 'ok', 'broken', 'unmatched');

-- CreateEnum
CREATE TYPE "university_status" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "scholarship_scope" AS ENUM ('list', 'university', 'all', 'criteria');

-- CreateEnum
CREATE TYPE "application_mode" AS ENUM ('separate_application', 'automatic_with_admission', 'nomination_by_university', 'unknown');

-- CreateEnum
CREATE TYPE "ai_policy" AS ENUM ('allowed', 'restricted', 'forbidden', 'unknown');

-- CreateEnum
CREATE TYPE "link_source" AS ENUM ('si_pdf', 'manual', 'programme_page', 'criteria', 'bulk', 'legacy_import');

-- CreateEnum
CREATE TYPE "link_status" AS ENUM ('confirmed', 'needs_review', 'rejected');

-- CreateEnum
CREATE TYPE "guide_status" AS ENUM ('active', 'completed', 'archived');

-- CreateEnum
CREATE TYPE "programme_outcome" AS ENUM ('pending', 'admitted', 'waitlisted', 'rejected', 'withdrawn');

-- CreateEnum
CREATE TYPE "step_state" AS ENUM ('pending', 'current', 'completed', 'overdue', 'skipped');

-- CreateEnum
CREATE TYPE "step_owner" AS ENUM ('student', 'advisor');

-- CreateEnum
CREATE TYPE "step_scope" AS ENUM ('global', 'destination', 'university', 'program_edition', 'scholarship');

-- CreateEnum
CREATE TYPE "override_mode" AS ENUM ('add', 'override', 'hide');

-- CreateEnum
CREATE TYPE "apply_mode" AS ENUM ('new_plans_only', 'add_to_existing');

-- CreateEnum
CREATE TYPE "document_target_type" AS ENUM ('program_edition', 'scholarship_edition');

-- CreateEnum
CREATE TYPE "document_project_status" AS ENUM ('interview', 'outline', 'drafting', 'ready', 'archived');

-- CreateEnum
CREATE TYPE "document_review_state" AS ENUM ('none', 'uploaded', 'in_review', 'verified', 'needs_changes');

-- CreateEnum
CREATE TYPE "message_role" AS ENUM ('user', 'assistant', 'tool', 'system');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('application', 'advisor', 'document', 'payment', 'deadline', 'system');

-- CreateEnum
CREATE TYPE "notification_priority" AS ENUM ('low', 'normal', 'high');

-- CreateEnum
CREATE TYPE "channel" AS ENUM ('email', 'sms', 'inapp');

-- CreateEnum
CREATE TYPE "delivery_status" AS ENUM ('queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'failed');

-- CreateEnum
CREATE TYPE "reminder_status" AS ENUM ('pending', 'sent', 'cancelled');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('active', 'trialing', 'past_due', 'canceled', 'expired');

-- CreateEnum
CREATE TYPE "subscription_source" AS ENUM ('paid', 'admin_grant', 'trial', 'legacy_migration');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'disputed');

-- CreateEnum
CREATE TYPE "payment_provider_key" AS ENUM ('stripe', 'paystack', 'flutterwave', 'remita');

-- CreateEnum
CREATE TYPE "provider_mode" AS ENUM ('test', 'live');

-- CreateEnum
CREATE TYPE "usage_kind" AS ENUM ('ai_cost', 'ai_tokens', 'sms', 'document');

-- CreateEnum
CREATE TYPE "portal_access_source" AS ENUM ('student_shared', 'advisor_created', 'legacy_import');

-- CreateEnum
CREATE TYPE "assignment_status" AS ENUM ('active', 'ended');

-- CreateEnum
CREATE TYPE "thread_sender_role" AS ENUM ('student', 'advisor', 'support', 'system');

-- CreateEnum
CREATE TYPE "ai_model_status" AS ENUM ('enabled', 'disabled');

-- CreateEnum
CREATE TYPE "route_version_status" AS ENUM ('draft', 'testing', 'active', 'superseded');

-- CreateEnum
CREATE TYPE "job_status" AS ENUM ('queued', 'running', 'succeeded', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "review_item_kind" AS ENUM ('new', 'match_ambiguous', 'diff', 'discontinued', 'link_unmatched', 'stale', 'step_override');

-- CreateEnum
CREATE TYPE "review_item_status" AS ENUM ('pending', 'accepted', 'edited', 'rejected');

-- CreateEnum
CREATE TYPE "portal_click_outcome" AS ENUM ('redirected', 'fallback_search', 'blocked');

-- CreateEnum
CREATE TYPE "upload_kind" AS ENUM ('student_document', 'admin_asset');

-- CreateTable
CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMPTZ,
    "name" TEXT,
    "password_hash" TEXT,
    "image" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'active',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "timezone" TEXT,
    "country" TEXT,
    "two_factor_secret_ciphertext" BYTEA,
    "two_factor_key_id" TEXT,
    "two_factor_enabled_at" TIMESTAMPTZ,
    "last_login_at" TIMESTAMPTZ,
    "last_active_at" TIMESTAMPTZ,
    "deleted_at" TIMESTAMPTZ,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_account" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_account_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "impersonator_id" UUID,
    "revoked_at" TIMESTAMPTZ,
    "two_factor_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_token" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "payload" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permission" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permission_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_role" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "granted_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_role_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "consent_log" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "kind" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "context" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_session" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "claimed_by_user_id" UUID,
    "claimed_at" TIMESTAMPTZ,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_number" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "e164" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "verified_at" TIMESTAMPTZ,
    "verification_code_hash" TEXT,
    "verification_expires_at" TIMESTAMPTZ,
    "verification_attempts" INTEGER NOT NULL DEFAULT 0,
    "sms_consent" BOOLEAN NOT NULL DEFAULT false,
    "sms_consent_at" TIMESTAMPTZ,
    "opted_out_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "phone_number_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_profile" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "data" JSONB NOT NULL,
    "nationality" TEXT,
    "degree_level" "degree_level",
    "completeness" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'chat',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT,
    "continent" TEXT,
    "phone_code" TEXT,
    "is_study_destination" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "country_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "city" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country_code" TEXT NOT NULL,
    "about" TEXT,
    "housing" JSONB,
    "cover_image" TEXT,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "city_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "university" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "university_code" TEXT,
    "country_code" TEXT NOT NULL,
    "city_id" UUID,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Stockholm',
    "website_url" TEXT,
    "logo_path" TEXT,
    "cover_image_path" TEXT,
    "ranking" INTEGER,
    "ranking_source" TEXT,
    "partnership" BOOLEAN NOT NULL DEFAULT false,
    "status" "university_status" NOT NULL DEFAULT 'active',
    "application_notes" TEXT,
    "fee_exemption_rules" JSONB,
    "contact" JSONB,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "university_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "university_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalised_name" TEXT NOT NULL,
    "level" "degree_level" NOT NULL DEFAULT 'master',
    "fields" TEXT[],
    "language" TEXT NOT NULL DEFAULT 'en',
    "study_pace" TEXT,
    "credits" INTEGER,
    "duration_months" INTEGER,
    "description" TEXT,
    "keywords" TEXT[],
    "editorial" JSONB,
    "editorial_approved_at" TIMESTAMPTZ,
    "discontinued_at" TIMESTAMPTZ,
    "successor_program_id" UUID,
    "merged_into_id" UUID,
    "legacy_ids" BIGINT[],
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admission_period" (
    "id" UUID NOT NULL,
    "system" TEXT NOT NULL DEFAULT 'universityadmissions',
    "portal_period_id" TEXT NOT NULL,
    "portal_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "term" "intake_term" NOT NULL,
    "academic_year" INTEGER NOT NULL,
    "status" "period_status" NOT NULL DEFAULT 'upcoming',
    "opens_at" TIMESTAMPTZ,
    "closes_at" TIMESTAMPTZ,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Stockholm',
    "round_dates" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "admission_period_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_url_template" (
    "id" UUID NOT NULL,
    "system" TEXT NOT NULL DEFAULT 'universityadmissions',
    "kind" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_url_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_edition" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "admission_period_id" UUID,
    "program_code" TEXT,
    "academic_year" INTEGER NOT NULL,
    "intake_term" "intake_term" NOT NULL,
    "status" "edition_status" NOT NULL DEFAULT 'expected',
    "review_status" "review_status" NOT NULL DEFAULT 'draft',
    "deadline_tz" TEXT NOT NULL DEFAULT 'Europe/Stockholm',
    "application_opens_at" TIMESTAMPTZ,
    "application_deadline" TIMESTAMPTZ,
    "documents_deadline" TIMESTAMPTZ,
    "late_window_ends_at" TIMESTAMPTZ,
    "late_application_allowed" BOOLEAN NOT NULL DEFAULT false,
    "deadline_rounds" JSONB,
    "start_date" DATE,
    "end_date" DATE,
    "tuition_currency" TEXT,
    "tuition_total" DECIMAL(12,2),
    "tuition_first_instalment" DECIMAL(12,2),
    "application_fee" DECIMAL(12,2),
    "fee_notes" TEXT,
    "requirements" JSONB,
    "requirements_version" INTEGER NOT NULL DEFAULT 1,
    "portal" JSONB,
    "portal_info" JSONB,
    "link_health" "link_health" NOT NULL DEFAULT 'unchecked',
    "link_checked_at" TIMESTAMPTZ,
    "si_eligible" BOOLEAN,
    "field_meta" JSONB,
    "needs_verification" TEXT[],
    "cloned_from_id" UUID,
    "published_at" TIMESTAMPTZ,
    "submitted_by" UUID,
    "submitted_at" TIMESTAMPTZ,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "review_note" TEXT,
    "verified_at" TIMESTAMPTZ,
    "verified_by" UUID,
    "created_by" UUID,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "program_edition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_code_history" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "admission_period_id" UUID,
    "edition_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_code_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_source" (
    "id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "kind" "source_kind" NOT NULL,
    "url" TEXT NOT NULL,
    "content_hash" TEXT,
    "fetched_at" TIMESTAMPTZ,
    "last_changed_at" TIMESTAMPTZ,
    "http_status" INTEGER,
    "storage_path" TEXT,
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_type" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "abbreviation" TEXT,
    "instructions" TEXT,
    "ai_policy" "ai_policy" NOT NULL DEFAULT 'allowed',
    "is_writable" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_document_requirement" (
    "id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "document_type_id" UUID NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "word_limit" INTEGER,
    "page_limit" INTEGER,
    "format" TEXT,
    "instructions" TEXT,
    "ai_policy" "ai_policy" NOT NULL DEFAULT 'unknown',
    "source_url" TEXT,
    "source_quote" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "program_document_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "funder" TEXT,
    "scope" "scholarship_scope" NOT NULL DEFAULT 'list',
    "university_id" UUID,
    "website_url" TEXT,
    "owner_id" UUID,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "scholarship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship_edition" (
    "id" UUID NOT NULL,
    "scholarship_id" UUID NOT NULL,
    "cycle_year" INTEGER NOT NULL,
    "label" TEXT,
    "status" "edition_status" NOT NULL DEFAULT 'expected',
    "review_status" "review_status" NOT NULL DEFAULT 'draft',
    "deadline_tz" TEXT NOT NULL DEFAULT 'Europe/Stockholm',
    "application_deadline" TIMESTAMPTZ,
    "notification_date" TIMESTAMPTZ,
    "acceptance_deadline" TIMESTAMPTZ,
    "award" JSONB,
    "eligibility" JSONB,
    "si_eligible" BOOLEAN NOT NULL DEFAULT false,
    "si_source_id" UUID,
    "si_source_page" INTEGER,
    "field_meta" JSONB,
    "needs_verification" TEXT[],
    "cloned_from_id" UUID,
    "published_at" TIMESTAMPTZ,
    "verified_at" TIMESTAMPTZ,
    "verified_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "scholarship_edition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship_program_link" (
    "id" UUID NOT NULL,
    "scholarship_edition_id" UUID NOT NULL,
    "program_edition_id" UUID NOT NULL,
    "source" "link_source" NOT NULL,
    "source_id" UUID,
    "source_page" INTEGER,
    "confidence" DECIMAL(4,3),
    "status" "link_status" NOT NULL DEFAULT 'confirmed',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scholarship_program_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship_source" (
    "id" UUID NOT NULL,
    "scholarship_edition_id" UUID NOT NULL,
    "kind" "source_kind" NOT NULL,
    "url" TEXT,
    "content_hash" TEXT,
    "fetched_at" TIMESTAMPTZ,
    "storage_path" TEXT,
    "quote" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scholarship_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship_requirement" (
    "id" UUID NOT NULL,
    "scholarship_edition_id" UUID NOT NULL,
    "application_mode" "application_mode" NOT NULL DEFAULT 'unknown',
    "apply_url" TEXT,
    "needs_portal_account" BOOLEAN,
    "documents" JSONB,
    "essay_prompts" JSONB,
    "references" JSONB,
    "selection_criteria" JSONB,
    "deadlines" JSONB,
    "renewal" JSONB,
    "unknown_fields" TEXT[],
    "source_quotes" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "scholarship_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_result" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "verdict" TEXT NOT NULL,
    "criteria" JSONB NOT NULL,
    "fit_reasons" JSONB,
    "engine_version" TEXT NOT NULL,
    "computed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_program" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "edition_id" UUID NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "entitlement_key" TEXT,
    "scope" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "track_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phase" (
    "id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "phase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "step_template" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "track_id" UUID NOT NULL,
    "phase_id" UUID,
    "scope_type" "step_scope" NOT NULL DEFAULT 'global',
    "scope_ref" TEXT,
    "override_mode" "override_mode" NOT NULL DEFAULT 'add',
    "application_type" TEXT,
    "status" "review_status" NOT NULL DEFAULT 'draft',
    "step_type" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "blocks" JSONB NOT NULL,
    "rules" JSONB NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 0,
    "effective_from" TIMESTAMPTZ,
    "source" JSONB,
    "legacy_ref" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "step_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "step_template_version" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "blocks" JSONB NOT NULL,
    "rules" JSONB NOT NULL,
    "change_note" TEXT,
    "apply_mode" "apply_mode" NOT NULL DEFAULT 'new_plans_only',
    "affected_guides" INTEGER,
    "published_by" UUID,
    "published_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "step_template_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "profile_id" UUID,
    "status" "guide_status" NOT NULL DEFAULT 'active',
    "academic_year" INTEGER,
    "intake_term" "intake_term",
    "admission_period_id" UUID,
    "accepted_program_id" UUID,
    "selection_locked_at" TIMESTAMPTZ,
    "track_key" TEXT,
    "legacy_application_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "guide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide_programme" (
    "id" UUID NOT NULL,
    "guide_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "rank" INTEGER NOT NULL,
    "outcome" "programme_outcome" NOT NULL DEFAULT 'pending',
    "outcome_at" TIMESTAMPTZ,
    "accepted" BOOLEAN NOT NULL DEFAULT false,
    "accepted_at" TIMESTAMPTZ,
    "added_to_portal_at" TIMESTAMPTZ,
    "locked_at" TIMESTAMPTZ,
    "deadline_snapshot" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "guide_programme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide_scholarship" (
    "id" UUID NOT NULL,
    "guide_id" UUID NOT NULL,
    "scholarship_edition_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guide_scholarship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide_event" (
    "id" UUID NOT NULL,
    "guide_id" UUID NOT NULL,
    "guide_step_id" UUID,
    "kind" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "time_zone" TEXT NOT NULL,
    "place" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guide_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guide_step" (
    "id" UUID NOT NULL,
    "guide_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "guide_programme_id" UUID,
    "guide_scholarship_id" UUID,
    "owner" "step_owner" NOT NULL DEFAULT 'student',
    "state" "step_state" NOT NULL DEFAULT 'pending',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "answers" JSONB,
    "due_at" TIMESTAMPTZ,
    "due_tz" TEXT,
    "event_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "completed_by" UUID,
    "advisor_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "guide_step_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_click" (
    "id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "user_id" UUID,
    "guide_id" UUID,
    "outcome" "portal_click_outcome" NOT NULL DEFAULT 'redirected',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_click_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_post" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT,
    "body" TEXT NOT NULL,
    "cover_image" TEXT,
    "categories" TEXT[],
    "tags" TEXT[],
    "seo" JSONB,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "publish_at" TIMESTAMPTZ,
    "published_at" TIMESTAMPTZ,
    "author_id" UUID,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "blog_post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "file_asset" (
    "id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "content_hash" TEXT,
    "owner_type" TEXT,
    "owner_id" UUID,
    "purpose" TEXT,
    "uploaded_by" UUID,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_entry" (
    "id" UUID NOT NULL,
    "slug" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tags" TEXT[],
    "applies_to" TEXT[],
    "region" TEXT,
    "unverified" BOOLEAN NOT NULL DEFAULT false,
    "source_url" TEXT,
    "last_verified_at" TIMESTAMPTZ,
    "owner_id" UUID,
    "status" "review_status" NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_entry_version" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "changed_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_entry_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "guest_session_id" UUID,
    "guide_id" UUID,
    "title" TEXT,
    "summary" TEXT,
    "state" JSONB,
    "last_message_at" TIMESTAMPTZ,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" "message_role" NOT NULL,
    "content" TEXT,
    "parts" JSONB,
    "ai_usage_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_project" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "target_type" "document_target_type" NOT NULL,
    "program_edition_id" UUID,
    "scholarship_edition_id" UUID,
    "document_type_id" UUID NOT NULL,
    "status" "document_project_status" NOT NULL DEFAULT 'interview',
    "title" TEXT,
    "current_version_id" UUID,
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "context_pack" JSONB,
    "meta" JSONB,
    "revisions_used" INTEGER NOT NULL DEFAULT 0,
    "revision_allowance" INTEGER,
    "folder_id" UUID,
    "deleted_at" TIMESTAMPTZ,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "document_project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_version" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT,
    "word_count" INTEGER,
    "language" TEXT,
    "readability" DECIMAL(5,2),
    "restored_from" INTEGER,
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_file" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "document_type_id" UUID,
    "folder_id" UUID,
    "target_type" "document_target_type",
    "target_id" UUID,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "storage_key" TEXT NOT NULL,
    "content_hash" TEXT,
    "scan_status" TEXT NOT NULL DEFAULT 'pending',
    "review_state" "document_review_state" NOT NULL DEFAULT 'uploaded',
    "review_reason" TEXT,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "extracted_text" TEXT,
    "word_count" INTEGER,
    "language" TEXT,
    "deleted_at" TIMESTAMPTZ,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_folder" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "target_type" "document_target_type",
    "target_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "story_entry" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "meta" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "story_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "share_grant" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "advisor_id" UUID NOT NULL,
    "project_id" UUID,
    "file_id" UUID,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "share_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_proposal" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" UUID,
    "patch" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_proposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "writing_template" (
    "id" UUID NOT NULL,
    "document_type_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "review_status" NOT NULL DEFAULT 'draft',
    "schema" JSONB,
    "validation" JSONB,
    "default_content" TEXT,
    "guidance" JSONB,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "writing_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL,
    "priority" "notification_priority" NOT NULL DEFAULT 'normal',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "action_url" TEXT,
    "action_label" TEXT,
    "related_type" TEXT,
    "related_id" TEXT,
    "read_at" TIMESTAMPTZ,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "rule_key" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "subject_type" TEXT,
    "subject_id" TEXT,
    "scheduled_at" TIMESTAMPTZ NOT NULL,
    "status" "reminder_status" NOT NULL DEFAULT 'pending',
    "sent_at" TIMESTAMPTZ,
    "payload" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "notification_id" UUID,
    "reminder_id" UUID,
    "template_key" TEXT,
    "channel" "channel" NOT NULL,
    "provider" TEXT,
    "provider_message_id" TEXT,
    "status" "delivery_status" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" BIGINT,
    "currency" TEXT,
    "country" TEXT,
    "error" TEXT,
    "fallback_of_id" UUID,
    "queued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ,
    "delivered_at" TIMESTAMPTZ,
    "opened_at" TIMESTAMPTZ,
    "clicked_at" TIMESTAMPTZ,
    "failed_at" TIMESTAMPTZ,

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preference" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "channels" JSONB NOT NULL,
    "categories" JSONB NOT NULL,
    "quiet_hours_start" TEXT,
    "quiet_hours_end" TEXT,
    "timezone" TEXT,
    "unsubscribed_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notification_preference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_template" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "variables" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "email_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_rule" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL,
    "template_key" TEXT,
    "channels" JSONB,
    "last_run_at" TIMESTAMPTZ,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "email_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "entitlements" JSONB NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_price" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "interval" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "region" TEXT,
    "provider" "payment_provider_key",
    "provider_price_ref" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plan_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'active',
    "source" "subscription_source" NOT NULL DEFAULT 'paid',
    "provider" "payment_provider_key",
    "provider_ref" TEXT,
    "order_id" UUID,
    "period_kind" TEXT,
    "current_period_start" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "current_period_end" TIMESTAMPTZ,
    "cancel_at" TIMESTAMPTZ,
    "canceled_at" TIMESTAMPTZ,
    "granted_by" UUID,
    "reason" TEXT,
    "legacy_ref" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_record" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "usage_kind" NOT NULL,
    "quantity" BIGINT NOT NULL,
    "cost_micros" BIGINT NOT NULL DEFAULT 0,
    "period_key" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "units" INTEGER NOT NULL DEFAULT 1,
    "provider" TEXT,
    "model" TEXT,
    "feature" TEXT,
    "conversation_id" UUID,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "error_class" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_slot_ledger" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "subscription_id" UUID,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "document_project_id" UUID,
    "target_type" TEXT,
    "target_id" UUID,
    "doc_type" TEXT,
    "consumed_at" TIMESTAMPTZ,
    "expires_at" TIMESTAMPTZ,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_slot_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlement_grant" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'documents',
    "count" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ,
    "reason" TEXT,
    "granted_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entitlement_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_redemption" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_redemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "percent_off" INTEGER,
    "amount_off_minor" INTEGER,
    "currency" TEXT,
    "plan_keys" TEXT[],
    "expires_at" TIMESTAMPTZ,
    "max_redemptions" INTEGER,
    "redeemed_count" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_order" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID,
    "coupon_id" UUID,
    "provider" "payment_provider_key",
    "provider_ref" TEXT,
    "status" "order_status" NOT NULL DEFAULT 'pending',
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "discount_minor" INTEGER NOT NULL DEFAULT 0,
    "refunded_minor" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "metadata" JSONB,
    "flags" TEXT[],
    "country" TEXT,
    "coupon_code" TEXT,
    "manual_refund_required" BOOLEAN NOT NULL DEFAULT false,
    "checkout_url" TEXT,
    "paid_at" TIMESTAMPTZ,
    "legacy_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payment_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_event" (
    "id" UUID NOT NULL,
    "order_id" UUID,
    "provider" "payment_provider_key" NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "signature_verified" BOOLEAN NOT NULL DEFAULT false,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "payment_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_provider_config" (
    "id" UUID NOT NULL,
    "provider" "payment_provider_key" NOT NULL,
    "mode" "provider_mode" NOT NULL DEFAULT 'test',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "routing" JSONB,
    "currencies" TEXT[],
    "countries" TEXT[],
    "methods" TEXT[],
    "credentials_ciphertext" BYTEA,
    "key_id" TEXT,
    "credentials_updated_at" TIMESTAMPTZ,
    "credentials_updated_by" UUID,
    "last_tested_at" TIMESTAMPTZ,
    "last_test_ok" BOOLEAN,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payment_provider_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advisor_assignment" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "advisor_id" UUID NOT NULL,
    "guide_id" UUID,
    "status" "assignment_status" NOT NULL DEFAULT 'active',
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ,
    "assigned_by" UUID,

    CONSTRAINT "advisor_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "advisor_id" UUID,
    "guide_id" UUID,
    "subject" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_message" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "sender_id" UUID,
    "sender_role" "thread_sender_role" NOT NULL,
    "body" TEXT NOT NULL,
    "attachments" JSONB,
    "read_by_student_at" TIMESTAMPTZ,
    "read_by_advisor_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_access" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "guide_id" UUID,
    "advisor_id" UUID,
    "source" "portal_access_source" NOT NULL DEFAULT 'student_shared',
    "ciphertext" BYTEA NOT NULL,
    "key_id" TEXT NOT NULL,
    "consent_log_id" UUID,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "last_revealed_at" TIMESTAMPTZ,
    "reveal_count" INTEGER NOT NULL DEFAULT 0,
    "consent_version" TEXT,
    "one_time" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "portal_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "actor_id" UUID,
    "actor_role" TEXT,
    "action" TEXT NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "impersonator_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ai_provider" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "credential_env_var" TEXT,
    "zero_retention" BOOLEAN NOT NULL DEFAULT false,
    "no_training" BOOLEAN NOT NULL DEFAULT false,
    "vendor_allow_list" TEXT[],
    "credential_ciphertext" BYTEA,
    "key_id" TEXT,
    "last_tested_at" TIMESTAMPTZ,
    "last_test_ok" BOOLEAN,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_model" (
    "id" UUID NOT NULL,
    "provider_id" UUID NOT NULL,
    "model_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "status" "ai_model_status" NOT NULL DEFAULT 'enabled',
    "input_price_micros" BIGINT NOT NULL,
    "output_price_micros" BIGINT NOT NULL,
    "context_window" INTEGER,
    "capabilities" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_model_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_route" (
    "id" UUID NOT NULL,
    "task_key" TEXT NOT NULL,
    "description" TEXT,
    "active_version_id" UUID,
    "kill_switch" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_route_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_route_version" (
    "id" UUID NOT NULL,
    "route_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "route_version_status" NOT NULL DEFAULT 'draft',
    "primary_model_id" UUID NOT NULL,
    "fallback_model_ids" TEXT[],
    "params" JSONB,
    "plan_overrides" JSONB,
    "canary_percent" INTEGER,
    "note" TEXT,
    "eval_score" DECIMAL(5,4),
    "created_by" UUID,
    "activated_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_route_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" BIGSERIAL NOT NULL,
    "user_id" UUID,
    "task_key" TEXT NOT NULL,
    "model_id" UUID,
    "route_version_id" UUID,
    "plan_key" TEXT,
    "conversation_id" UUID,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micros" BIGINT NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "prompt_version" TEXT,
    "provider_id" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "error_class" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_test_report" (
    "id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "task_key" TEXT NOT NULL,
    "cases" INTEGER NOT NULL,
    "passed" INTEGER NOT NULL,
    "pass_rate" DECIMAL(5,4) NOT NULL,
    "cost_micros" BIGINT NOT NULL DEFAULT 0,
    "p50_ms" INTEGER,
    "p95_ms" INTEGER,
    "baseline" JSONB,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_test_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "global_kill_switch" BOOLEAN NOT NULL DEFAULT false,
    "daily_cost_ceiling_micros" BIGINT,
    "debug_sample" JSONB,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_debug_sample" (
    "id" UUID NOT NULL,
    "task_key" TEXT NOT NULL,
    "model_id" UUID,
    "request" JSONB NOT NULL,
    "response" JSONB,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_debug_sample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingestion_job" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" "job_status" NOT NULL DEFAULT 'queued',
    "params" JSONB,
    "stats" JSONB,
    "cost_estimate_micros" BIGINT,
    "cost_actual_micros" BIGINT,
    "budget_cap_micros" BIGINT,
    "error" TEXT,
    "created_by" UUID,
    "started_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingestion_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingestion_review_item" (
    "id" UUID NOT NULL,
    "job_id" UUID,
    "kind" "review_item_kind" NOT NULL,
    "status" "review_item_status" NOT NULL DEFAULT 'pending',
    "program_id" UUID,
    "edition_id" UUID,
    "scholarship_id" UUID,
    "scholarship_edition_id" UUID,
    "proposed" JSONB NOT NULL,
    "evidence" JSONB,
    "anomalies" TEXT[],
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingestion_review_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etl_run" (
    "id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "report" JSONB,

    CONSTRAINT "etl_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etl_id_map" (
    "entity" TEXT NOT NULL,
    "legacy_id" TEXT NOT NULL,
    "new_id" TEXT NOT NULL,
    "checksum" TEXT,
    "run_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etl_id_map_pkey" PRIMARY KEY ("entity","legacy_id")
);

-- CreateTable
CREATE TABLE "etl_quarantine" (
    "id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "legacy_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "run_id" UUID,
    "resolved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etl_quarantine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_email_key" ON "app_user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "app_user_legacy_id_key" ON "app_user"("legacy_id");

-- CreateIndex
CREATE INDEX "app_user_status_idx" ON "app_user"("status");

-- CreateIndex
CREATE INDEX "app_user_last_active_at_idx" ON "app_user"("last_active_at");

-- CreateIndex
CREATE INDEX "auth_account_user_id_idx" ON "auth_account"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_account_provider_provider_account_id_key" ON "auth_account"("provider", "provider_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "session"("token_hash");

-- CreateIndex
CREATE INDEX "session_user_id_idx" ON "session"("user_id");

-- CreateIndex
CREATE INDEX "session_expires_at_idx" ON "session"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "verification_token_token_hash_key" ON "verification_token"("token_hash");

-- CreateIndex
CREATE INDEX "verification_token_identifier_purpose_idx" ON "verification_token"("identifier", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "role_key_key" ON "role"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permission_key_key" ON "permission"("key");

-- CreateIndex
CREATE INDEX "user_role_role_id_idx" ON "user_role"("role_id");

-- CreateIndex
CREATE INDEX "consent_log_user_id_kind_created_at_idx" ON "consent_log"("user_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "consent_log_guest_session_id_idx" ON "consent_log"("guest_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_session_token_hash_key" ON "guest_session"("token_hash");

-- CreateIndex
CREATE INDEX "guest_session_expires_at_idx" ON "guest_session"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "phone_number_e164_key" ON "phone_number"("e164");

-- CreateIndex
CREATE INDEX "phone_number_user_id_idx" ON "phone_number"("user_id");

-- CreateIndex
CREATE INDEX "student_profile_user_id_is_active_idx" ON "student_profile"("user_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "student_profile_user_id_version_key" ON "student_profile"("user_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "city_slug_key" ON "city"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "city_legacy_id_key" ON "city"("legacy_id");

-- CreateIndex
CREATE INDEX "city_country_code_idx" ON "city"("country_code");

-- CreateIndex
CREATE UNIQUE INDEX "university_slug_key" ON "university"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "university_legacy_id_key" ON "university"("legacy_id");

-- CreateIndex
CREATE INDEX "university_country_code_idx" ON "university"("country_code");

-- CreateIndex
CREATE INDEX "university_university_code_idx" ON "university"("university_code");

-- CreateIndex
CREATE INDEX "university_partnership_idx" ON "university"("partnership");

-- CreateIndex
CREATE UNIQUE INDEX "program_slug_key" ON "program"("slug");

-- CreateIndex
CREATE INDEX "program_university_id_normalised_name_level_idx" ON "program"("university_id", "normalised_name", "level");

-- CreateIndex
CREATE INDEX "program_language_idx" ON "program"("language");

-- CreateIndex
CREATE UNIQUE INDEX "admission_period_system_portal_period_id_key" ON "admission_period"("system", "portal_period_id");

-- CreateIndex
CREATE UNIQUE INDEX "admission_period_system_portal_code_key" ON "admission_period"("system", "portal_code");

-- CreateIndex
CREATE UNIQUE INDEX "portal_url_template_system_kind_version_key" ON "portal_url_template"("system", "kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "program_edition_legacy_id_key" ON "program_edition"("legacy_id");

-- CreateIndex
CREATE INDEX "program_edition_status_review_status_idx" ON "program_edition"("status", "review_status");

-- CreateIndex
CREATE INDEX "program_edition_application_deadline_idx" ON "program_edition"("application_deadline");

-- CreateIndex
CREATE INDEX "program_edition_program_code_idx" ON "program_edition"("program_code");

-- CreateIndex
CREATE UNIQUE INDEX "program_edition_program_id_academic_year_intake_term_key" ON "program_edition"("program_id", "academic_year", "intake_term");

-- CreateIndex
CREATE UNIQUE INDEX "program_edition_admission_period_id_program_code_key" ON "program_edition"("admission_period_id", "program_code");

-- CreateIndex
CREATE INDEX "program_code_history_code_idx" ON "program_code_history"("code");

-- CreateIndex
CREATE INDEX "program_code_history_program_id_idx" ON "program_code_history"("program_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_code_history_code_admission_period_id_key" ON "program_code_history"("code", "admission_period_id");

-- CreateIndex
CREATE INDEX "program_source_content_hash_idx" ON "program_source"("content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "program_source_edition_id_kind_url_key" ON "program_source"("edition_id", "kind", "url");

-- CreateIndex
CREATE UNIQUE INDEX "document_type_slug_key" ON "document_type"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "document_type_legacy_id_key" ON "document_type"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "program_document_requirement_edition_id_document_type_id_key" ON "program_document_requirement"("edition_id", "document_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_slug_key" ON "scholarship"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_legacy_id_key" ON "scholarship"("legacy_id");

-- CreateIndex
CREATE INDEX "scholarship_edition_review_status_status_idx" ON "scholarship_edition"("review_status", "status");

-- CreateIndex
CREATE INDEX "scholarship_edition_application_deadline_idx" ON "scholarship_edition"("application_deadline");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_edition_scholarship_id_cycle_year_key" ON "scholarship_edition"("scholarship_id", "cycle_year");

-- CreateIndex
CREATE INDEX "scholarship_program_link_program_edition_id_idx" ON "scholarship_program_link"("program_edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_program_link_scholarship_edition_id_program_edi_key" ON "scholarship_program_link"("scholarship_edition_id", "program_edition_id");

-- CreateIndex
CREATE INDEX "scholarship_source_scholarship_edition_id_idx" ON "scholarship_source"("scholarship_edition_id");

-- CreateIndex
CREATE INDEX "scholarship_source_content_hash_idx" ON "scholarship_source"("content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_requirement_scholarship_edition_id_key" ON "scholarship_requirement"("scholarship_edition_id");

-- CreateIndex
CREATE INDEX "match_result_user_id_verdict_idx" ON "match_result"("user_id", "verdict");

-- CreateIndex
CREATE INDEX "match_result_edition_id_idx" ON "match_result"("edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_result_profile_id_edition_id_engine_version_key" ON "match_result"("profile_id", "edition_id", "engine_version");

-- CreateIndex
CREATE INDEX "saved_program_edition_id_idx" ON "saved_program"("edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "saved_program_user_id_edition_id_key" ON "saved_program"("user_id", "edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "saved_program_guest_session_id_edition_id_key" ON "saved_program"("guest_session_id", "edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "track_key_key" ON "track"("key");

-- CreateIndex
CREATE UNIQUE INDEX "phase_track_id_key_key" ON "phase"("track_id", "key");

-- CreateIndex
CREATE INDEX "step_template_track_id_status_idx" ON "step_template"("track_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "step_template_key_scope_type_scope_ref_key" ON "step_template"("key", "scope_type", "scope_ref");

-- CreateIndex
CREATE UNIQUE INDEX "step_template_version_template_id_version_key" ON "step_template_version"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guide_legacy_application_id_key" ON "guide"("legacy_application_id");

-- CreateIndex
CREATE INDEX "guide_user_id_status_idx" ON "guide"("user_id", "status");

-- CreateIndex
CREATE INDEX "guide_programme_edition_id_idx" ON "guide_programme"("edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "guide_programme_guide_id_edition_id_key" ON "guide_programme"("guide_id", "edition_id");

-- CreateIndex
CREATE UNIQUE INDEX "guide_scholarship_guide_id_scholarship_edition_id_key" ON "guide_scholarship"("guide_id", "scholarship_edition_id");

-- CreateIndex
CREATE INDEX "guide_event_guide_id_starts_at_idx" ON "guide_event"("guide_id", "starts_at");

-- CreateIndex
CREATE INDEX "guide_event_starts_at_idx" ON "guide_event"("starts_at");

-- CreateIndex
CREATE INDEX "guide_step_guide_id_state_idx" ON "guide_step"("guide_id", "state");

-- CreateIndex
CREATE INDEX "guide_step_due_at_idx" ON "guide_step"("due_at");

-- CreateIndex
CREATE INDEX "guide_step_template_id_idx" ON "guide_step"("template_id");

-- CreateIndex
CREATE INDEX "portal_click_edition_id_created_at_idx" ON "portal_click"("edition_id", "created_at");

-- CreateIndex
CREATE INDEX "portal_click_user_id_idx" ON "portal_click"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "blog_post_slug_key" ON "blog_post"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "blog_post_legacy_id_key" ON "blog_post"("legacy_id");

-- CreateIndex
CREATE INDEX "blog_post_status_published_at_idx" ON "blog_post"("status", "published_at");

-- CreateIndex
CREATE INDEX "file_asset_owner_type_owner_id_idx" ON "file_asset"("owner_type", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "file_asset_bucket_storage_key_key" ON "file_asset"("bucket", "storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entry_slug_key" ON "knowledge_entry"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entry_legacy_id_key" ON "knowledge_entry"("legacy_id");

-- CreateIndex
CREATE INDEX "knowledge_entry_status_idx" ON "knowledge_entry"("status");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entry_version_entry_id_version_key" ON "knowledge_entry_version"("entry_id", "version");

-- CreateIndex
CREATE INDEX "conversation_user_id_last_message_at_idx" ON "conversation"("user_id", "last_message_at");

-- CreateIndex
CREATE INDEX "conversation_guest_session_id_idx" ON "conversation"("guest_session_id");

-- CreateIndex
CREATE INDEX "message_conversation_id_created_at_idx" ON "message"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_project_legacy_id_key" ON "document_project"("legacy_id");

-- CreateIndex
CREATE INDEX "document_project_user_id_status_idx" ON "document_project"("user_id", "status");

-- CreateIndex
CREATE INDEX "document_project_user_id_deleted_at_idx" ON "document_project"("user_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_project_id_version_key" ON "document_version"("project_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "document_file_legacy_id_key" ON "document_file"("legacy_id");

-- CreateIndex
CREATE INDEX "document_file_user_id_deleted_at_idx" ON "document_file"("user_id", "deleted_at");

-- CreateIndex
CREATE INDEX "document_file_storage_key_idx" ON "document_file"("storage_key");

-- CreateIndex
CREATE INDEX "document_folder_user_id_idx" ON "document_folder"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_folder_user_id_target_type_target_id_key" ON "document_folder"("user_id", "target_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "story_entry_user_id_topic_key" ON "story_entry"("user_id", "topic");

-- CreateIndex
CREATE INDEX "share_grant_advisor_id_revoked_at_idx" ON "share_grant"("advisor_id", "revoked_at");

-- CreateIndex
CREATE INDEX "share_grant_owner_id_idx" ON "share_grant"("owner_id");

-- CreateIndex
CREATE INDEX "profile_proposal_user_id_status_idx" ON "profile_proposal"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "writing_template_legacy_id_key" ON "writing_template"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "writing_template_key_version_key" ON "writing_template"("key", "version");

-- CreateIndex
CREATE INDEX "notification_user_id_read_at_created_at_idx" ON "notification"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notification_created_at_idx" ON "notification"("created_at");

-- CreateIndex
CREATE INDEX "reminder_status_scheduled_at_idx" ON "reminder"("status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_user_id_rule_key_period_key_key" ON "reminder"("user_id", "rule_key", "period_key");

-- CreateIndex
CREATE INDEX "notification_delivery_user_id_queued_at_idx" ON "notification_delivery"("user_id", "queued_at");

-- CreateIndex
CREATE INDEX "notification_delivery_status_channel_idx" ON "notification_delivery"("status", "channel");

-- CreateIndex
CREATE INDEX "notification_delivery_provider_message_id_idx" ON "notification_delivery"("provider_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preference_user_id_key" ON "notification_preference"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_template_key_locale_key" ON "email_template"("key", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "email_rule_key_key" ON "email_rule"("key");

-- CreateIndex
CREATE UNIQUE INDEX "plan_key_key" ON "plan"("key");

-- CreateIndex
CREATE INDEX "plan_price_plan_id_active_idx" ON "plan_price"("plan_id", "active");

-- CreateIndex
CREATE INDEX "subscription_user_id_status_idx" ON "subscription"("user_id", "status");

-- CreateIndex
CREATE INDEX "subscription_current_period_end_idx" ON "subscription"("current_period_end");

-- CreateIndex
CREATE INDEX "usage_record_user_id_kind_period_key_idx" ON "usage_record"("user_id", "kind", "period_key");

-- CreateIndex
CREATE UNIQUE INDEX "usage_record_user_id_kind_ref_id_key" ON "usage_record"("user_id", "kind", "ref_id");

-- CreateIndex
CREATE INDEX "document_slot_ledger_user_id_created_at_idx" ON "document_slot_ledger"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_slot_ledger_user_id_target_type_target_id_doc_type_key" ON "document_slot_ledger"("user_id", "target_type", "target_id", "doc_type");

-- CreateIndex
CREATE UNIQUE INDEX "document_slot_ledger_document_project_id_reason_key" ON "document_slot_ledger"("document_project_id", "reason");

-- CreateIndex
CREATE INDEX "entitlement_grant_user_id_idx" ON "entitlement_grant"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemption_order_id_key" ON "coupon_redemption"("order_id");

-- CreateIndex
CREATE INDEX "coupon_redemption_coupon_id_idx" ON "coupon_redemption"("coupon_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_code_key" ON "coupon"("code");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_legacy_id_key" ON "coupon"("legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_order_idempotency_key_key" ON "payment_order"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payment_order_legacy_id_key" ON "payment_order"("legacy_id");

-- CreateIndex
CREATE INDEX "payment_order_user_id_status_idx" ON "payment_order"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_order_provider_provider_ref_key" ON "payment_order"("provider", "provider_ref");

-- CreateIndex
CREATE INDEX "payment_event_order_id_idx" ON "payment_event"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_event_provider_event_id_key" ON "payment_event"("provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_config_provider_mode_key" ON "payment_provider_config"("provider", "mode");

-- CreateIndex
CREATE INDEX "advisor_assignment_advisor_id_status_idx" ON "advisor_assignment"("advisor_id", "status");

-- CreateIndex
CREATE INDEX "advisor_assignment_student_id_status_idx" ON "advisor_assignment"("student_id", "status");

-- CreateIndex
CREATE INDEX "thread_student_id_idx" ON "thread"("student_id");

-- CreateIndex
CREATE INDEX "thread_advisor_id_idx" ON "thread"("advisor_id");

-- CreateIndex
CREATE INDEX "thread_message_thread_id_created_at_idx" ON "thread_message"("thread_id", "created_at");

-- CreateIndex
CREATE INDEX "portal_access_student_id_idx" ON "portal_access"("student_id");

-- CreateIndex
CREATE INDEX "portal_access_advisor_id_idx" ON "portal_access"("advisor_id");

-- CreateIndex
CREATE INDEX "portal_access_expires_at_idx" ON "portal_access"("expires_at");

-- CreateIndex
CREATE INDEX "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_target_type_target_id_idx" ON "audit_log"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_log_action_created_at_idx" ON "audit_log"("action", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_provider_key_key" ON "ai_provider"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ai_model_provider_id_model_id_key" ON "ai_model"("provider_id", "model_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_route_task_key_key" ON "ai_route"("task_key");

-- CreateIndex
CREATE UNIQUE INDEX "ai_route_version_route_id_version_key" ON "ai_route_version"("route_id", "version");

-- CreateIndex
CREATE INDEX "ai_usage_user_id_created_at_idx" ON "ai_usage"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_task_key_created_at_idx" ON "ai_usage"("task_key", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_created_at_idx" ON "ai_usage"("created_at");

-- CreateIndex
CREATE INDEX "ai_test_report_model_id_task_key_at_idx" ON "ai_test_report"("model_id", "task_key", "at");

-- CreateIndex
CREATE INDEX "ai_debug_sample_expires_at_idx" ON "ai_debug_sample"("expires_at");

-- CreateIndex
CREATE INDEX "ai_debug_sample_task_key_at_idx" ON "ai_debug_sample"("task_key", "at");

-- CreateIndex
CREATE INDEX "ingestion_job_status_created_at_idx" ON "ingestion_job"("status", "created_at");

-- CreateIndex
CREATE INDEX "ingestion_review_item_status_kind_idx" ON "ingestion_review_item"("status", "kind");

-- CreateIndex
CREATE INDEX "ingestion_review_item_edition_id_idx" ON "ingestion_review_item"("edition_id");

-- CreateIndex
CREATE INDEX "ingestion_review_item_job_id_idx" ON "ingestion_review_item"("job_id");

-- CreateIndex
CREATE INDEX "etl_quarantine_entity_reason_idx" ON "etl_quarantine"("entity", "reason");

-- AddForeignKey
ALTER TABLE "auth_account" ADD CONSTRAINT "auth_account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role" ADD CONSTRAINT "user_role_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_log" ADD CONSTRAINT "consent_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_session" ADD CONSTRAINT "guest_session_claimed_by_user_id_fkey" FOREIGN KEY ("claimed_by_user_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phone_number" ADD CONSTRAINT "phone_number_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_profile" ADD CONSTRAINT "student_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "country"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "university" ADD CONSTRAINT "university_country_code_fkey" FOREIGN KEY ("country_code") REFERENCES "country"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "university" ADD CONSTRAINT "university_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "city"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program" ADD CONSTRAINT "program_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_edition" ADD CONSTRAINT "program_edition_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_edition" ADD CONSTRAINT "program_edition_admission_period_id_fkey" FOREIGN KEY ("admission_period_id") REFERENCES "admission_period"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_edition" ADD CONSTRAINT "program_edition_cloned_from_id_fkey" FOREIGN KEY ("cloned_from_id") REFERENCES "program_edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_code_history" ADD CONSTRAINT "program_code_history_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "program"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_code_history" ADD CONSTRAINT "program_code_history_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_source" ADD CONSTRAINT "program_source_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_document_requirement" ADD CONSTRAINT "program_document_requirement_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_document_requirement" ADD CONSTRAINT "program_document_requirement_document_type_id_fkey" FOREIGN KEY ("document_type_id") REFERENCES "document_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship" ADD CONSTRAINT "scholarship_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_edition" ADD CONSTRAINT "scholarship_edition_scholarship_id_fkey" FOREIGN KEY ("scholarship_id") REFERENCES "scholarship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_program_link" ADD CONSTRAINT "scholarship_program_link_scholarship_edition_id_fkey" FOREIGN KEY ("scholarship_edition_id") REFERENCES "scholarship_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_program_link" ADD CONSTRAINT "scholarship_program_link_program_edition_id_fkey" FOREIGN KEY ("program_edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_source" ADD CONSTRAINT "scholarship_source_scholarship_edition_id_fkey" FOREIGN KEY ("scholarship_edition_id") REFERENCES "scholarship_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_requirement" ADD CONSTRAINT "scholarship_requirement_scholarship_edition_id_fkey" FOREIGN KEY ("scholarship_edition_id") REFERENCES "scholarship_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_result" ADD CONSTRAINT "match_result_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_result" ADD CONSTRAINT "match_result_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "student_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_result" ADD CONSTRAINT "match_result_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_program" ADD CONSTRAINT "saved_program_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_program" ADD CONSTRAINT "saved_program_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_program" ADD CONSTRAINT "saved_program_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phase" ADD CONSTRAINT "phase_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_template" ADD CONSTRAINT "step_template_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_template" ADD CONSTRAINT "step_template_phase_id_fkey" FOREIGN KEY ("phase_id") REFERENCES "phase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_template_version" ADD CONSTRAINT "step_template_version_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "step_template"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide" ADD CONSTRAINT "guide_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide" ADD CONSTRAINT "guide_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "student_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_programme" ADD CONSTRAINT "guide_programme_guide_id_fkey" FOREIGN KEY ("guide_id") REFERENCES "guide"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_programme" ADD CONSTRAINT "guide_programme_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_scholarship" ADD CONSTRAINT "guide_scholarship_guide_id_fkey" FOREIGN KEY ("guide_id") REFERENCES "guide"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_scholarship" ADD CONSTRAINT "guide_scholarship_scholarship_edition_id_fkey" FOREIGN KEY ("scholarship_edition_id") REFERENCES "scholarship_edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_event" ADD CONSTRAINT "guide_event_guide_id_fkey" FOREIGN KEY ("guide_id") REFERENCES "guide"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_event" ADD CONSTRAINT "guide_event_guide_step_id_fkey" FOREIGN KEY ("guide_step_id") REFERENCES "guide_step"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_guide_id_fkey" FOREIGN KEY ("guide_id") REFERENCES "guide"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "step_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "step_template_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_guide_programme_id_fkey" FOREIGN KEY ("guide_programme_id") REFERENCES "guide_programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guide_step" ADD CONSTRAINT "guide_step_guide_scholarship_id_fkey" FOREIGN KEY ("guide_scholarship_id") REFERENCES "guide_scholarship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_click" ADD CONSTRAINT "portal_click_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "program_edition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_entry_version" ADD CONSTRAINT "knowledge_entry_version_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "knowledge_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_guest_session_id_fkey" FOREIGN KEY ("guest_session_id") REFERENCES "guest_session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message" ADD CONSTRAINT "message_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_program_edition_id_fkey" FOREIGN KEY ("program_edition_id") REFERENCES "program_edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_scholarship_edition_id_fkey" FOREIGN KEY ("scholarship_edition_id") REFERENCES "scholarship_edition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_document_type_id_fkey" FOREIGN KEY ("document_type_id") REFERENCES "document_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_project" ADD CONSTRAINT "document_project_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "document_folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "document_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_document_type_id_fkey" FOREIGN KEY ("document_type_id") REFERENCES "document_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "document_folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_folder" ADD CONSTRAINT "document_folder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "story_entry" ADD CONSTRAINT "story_entry_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_grant" ADD CONSTRAINT "share_grant_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_grant" ADD CONSTRAINT "share_grant_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_grant" ADD CONSTRAINT "share_grant_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "document_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_grant" ADD CONSTRAINT "share_grant_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "document_file"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_proposal" ADD CONSTRAINT "profile_proposal_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "writing_template" ADD CONSTRAINT "writing_template_document_type_id_fkey" FOREIGN KEY ("document_type_id") REFERENCES "document_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_reminder_id_fkey" FOREIGN KEY ("reminder_id") REFERENCES "reminder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_fallback_of_id_fkey" FOREIGN KEY ("fallback_of_id") REFERENCES "notification_delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_price" ADD CONSTRAINT "plan_price_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_record" ADD CONSTRAINT "usage_record_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_slot_ledger" ADD CONSTRAINT "document_slot_ledger_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlement_grant" ADD CONSTRAINT "entitlement_grant_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemption" ADD CONSTRAINT "coupon_redemption_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemption" ADD CONSTRAINT "coupon_redemption_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "payment_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_order" ADD CONSTRAINT "payment_order_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_event" ADD CONSTRAINT "payment_event_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "payment_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisor_assignment" ADD CONSTRAINT "advisor_assignment_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisor_assignment" ADD CONSTRAINT "advisor_assignment_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread" ADD CONSTRAINT "thread_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread" ADD CONSTRAINT "thread_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_message" ADD CONSTRAINT "thread_message_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_access" ADD CONSTRAINT "portal_access_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_access" ADD CONSTRAINT "portal_access_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_model" ADD CONSTRAINT "ai_model_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "ai_provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_route_version" ADD CONSTRAINT "ai_route_version_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "ai_route"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_route_version" ADD CONSTRAINT "ai_route_version_primary_model_id_fkey" FOREIGN KEY ("primary_model_id") REFERENCES "ai_model"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_test_report" ADD CONSTRAINT "ai_test_report_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "ai_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingestion_review_item" ADD CONSTRAINT "ingestion_review_item_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "ingestion_job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

