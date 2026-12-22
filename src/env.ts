import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const moduleMode = z.enum(["fake", "real"]).optional();
const flag = z.enum(["true", "false"]).optional();

/**
 * All configuration enters through here. No secrets in the repo: see `.env.example` (names only).
 * Provider API keys for AI are referenced by NAME in the database; the values live here / in the secret manager.
 * `SKIP_ENV_VALIDATION=1` lets CI and `next build` run without secrets.
 */
export const env = createEnv({
  server: {
    // --- core ---
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().url(),
    DIRECT_URL: z.string().url().optional(),
    AUTH_SECRET: z.string().min(32),
    AUTH_GOOGLE_ID: z.string().optional(),
    AUTH_GOOGLE_SECRET: z.string().optional(),
    // --- module selection (REBUILD_PLAN §3 rule 4): fake|real; default fake outside production ---
    MODULE_ALL: moduleMode,
    MODULE_ACCOUNTS: moduleMode,
    MODULE_CATALOG: moduleMode,
    MODULE_INGESTION: moduleMode,
    MODULE_MATCHING: moduleMode,
    MODULE_GUIDES: moduleMode,
    MODULE_CHAT: moduleMode,
    MODULE_DOCUMENTS: moduleMode,
    MODULE_NOTIFICATIONS: moduleMode,
    MODULE_BILLING: moduleMode,
    MODULE_KNOWLEDGE: moduleMode,
    MODULE_ADMIN: moduleMode,
    MODULE_AI: moduleMode,
    // --- Supabase (EU region) ---
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    // --- AI gateway providers (keys by env; models/routes are DB data) ---
    ANTHROPIC_API_KEY: z.string().optional(),
    OPENROUTER_API_KEY: z.string().optional(),
    AI_DISABLED: flag, // global "AI off, templates only" kill switch
    // --- payments (env overrides the encrypted admin-entered keys) ---
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    PAYSTACK_SECRET_KEY: z.string().optional(),
    FLUTTERWAVE_SECRET_KEY: z.string().optional(),
    FLUTTERWAVE_WEBHOOK_HASH: z.string().optional(),
    REMITA_MERCHANT_ID: z.string().optional(),
    REMITA_API_KEY: z.string().optional(),
    // --- encryption: master key for envelope encryption (provider keys, portal-access vault) ---
    CRYPTO_MASTER_KEY: z.string().min(32).optional(), // base64 32 bytes
    // --- email / SMS ---
    BREVO_API_KEY: z.string().optional(),
    SMS_PROVIDER: z.enum(["twilio", "vonage", "none"]).optional(),
    SMS_API_KEY: z.string().optional(),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_MESSAGING_SERVICE_SID: z.string().optional(),
    TWILIO_FROM: z.string().optional(),
    TERMII_API_KEY: z.string().optional(),
    TERMII_SENDER_ID: z.string().optional(),
    TERMII_CHANNEL: z.enum(["generic", "dnd"]).optional(),
    // --- background jobs, errors, analytics ---
    INNGEST_EVENT_KEY: z.string().optional(),
    INNGEST_SIGNING_KEY: z.string().optional(),
    SENTRY_DSN: z.string().url().optional(),
    SENTRY_AUTH_TOKEN: z.string().optional(),
    // --- shared rate limits (optional: without them the database is used) ---
    UPSTASH_REDIS_REST_URL: z.string().url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
    // --- bot protection ---
    TURNSTILE_SECRET_KEY: z.string().optional(),
    TURNSTILE_SITE_KEY: z.string().optional(),
    APP_URL: z.string().url().optional(), // server-side absolute URL (emails, redirects)
    E2E_AUTH: flag, // test-only auth shortcut; must never be "true" in production
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.string().url(),
    NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
    NEXT_PUBLIC_SENTRY_DSN: z.string().url().optional(),
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  },
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_GOOGLE_ID: process.env.AUTH_GOOGLE_ID,
    AUTH_GOOGLE_SECRET: process.env.AUTH_GOOGLE_SECRET,
    MODULE_ALL: process.env.MODULE_ALL,
    MODULE_ACCOUNTS: process.env.MODULE_ACCOUNTS,
    MODULE_CATALOG: process.env.MODULE_CATALOG,
    MODULE_INGESTION: process.env.MODULE_INGESTION,
    MODULE_MATCHING: process.env.MODULE_MATCHING,
    MODULE_GUIDES: process.env.MODULE_GUIDES,
    MODULE_CHAT: process.env.MODULE_CHAT,
    MODULE_DOCUMENTS: process.env.MODULE_DOCUMENTS,
    MODULE_NOTIFICATIONS: process.env.MODULE_NOTIFICATIONS,
    MODULE_BILLING: process.env.MODULE_BILLING,
    MODULE_KNOWLEDGE: process.env.MODULE_KNOWLEDGE,
    MODULE_ADMIN: process.env.MODULE_ADMIN,
    MODULE_AI: process.env.MODULE_AI,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    AI_DISABLED: process.env.AI_DISABLED,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY,
    FLUTTERWAVE_SECRET_KEY: process.env.FLUTTERWAVE_SECRET_KEY,
    FLUTTERWAVE_WEBHOOK_HASH: process.env.FLUTTERWAVE_WEBHOOK_HASH,
    REMITA_MERCHANT_ID: process.env.REMITA_MERCHANT_ID,
    REMITA_API_KEY: process.env.REMITA_API_KEY,
    CRYPTO_MASTER_KEY: process.env.CRYPTO_MASTER_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    SMS_PROVIDER: process.env.SMS_PROVIDER,
    SMS_API_KEY: process.env.SMS_API_KEY,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_MESSAGING_SERVICE_SID: process.env.TWILIO_MESSAGING_SERVICE_SID,
    TWILIO_FROM: process.env.TWILIO_FROM,
    TERMII_API_KEY: process.env.TERMII_API_KEY,
    TERMII_SENDER_ID: process.env.TERMII_SENDER_ID,
    TERMII_CHANNEL: process.env.TERMII_CHANNEL,
    INNGEST_EVENT_KEY: process.env.INNGEST_EVENT_KEY,
    INNGEST_SIGNING_KEY: process.env.INNGEST_SIGNING_KEY,
    SENTRY_DSN: process.env.SENTRY_DSN,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
    TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
    APP_URL: process.env.APP_URL,
    E2E_AUTH: process.env.E2E_AUTH,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  },
  // Not during `next build` (CI/Vercel preview builds have no secrets). The runtime guard (src/server/config.ts) and /api/health still refuse a bad config.
  skipValidation: !!process.env.SKIP_ENV_VALIDATION || process.env.NEXT_PHASE === "phase-production-build",
});
