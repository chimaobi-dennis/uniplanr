import { z } from "zod";
import { PlanKeySchema, type PlanKey } from "../../contracts/billing";

export type {
  BudgetCheck,
  DocumentSlotResult,
  Entitlements,
  PaymentProviderKey,
  PlanKey,
  ProviderCapabilities,
} from "../../contracts/billing";

/** Contract dates are ISO-8601 strings; this module stores Dates and converts at the boundary. */
const PlanKeyZ = PlanKeySchema;

export const PeriodKind = z.enum(["monthly", "season_pass"]);
export type PeriodKind = z.infer<typeof PeriodKind>;

/** Money is always integer minor units (or micro-USD for AI cost). Never float. */
export const PlanConfig = z.object({
  key: PlanKeyZ,
  name: z.string(),
  documents: z.object({
    /** null = fair-use unlimited. */
    limit: z.number().int().nonnegative().nullable(),
    revisionsPerDocument: z.number().int().nonnegative(),
    /** free: a lifetime starter allowance instead of a renewing one. */
    lifetime: z.boolean().optional(),
  }),
  smsMonthlyCap: z.number().int().nonnegative(),
  aiBudgetMicroUsd: z.number().int().nonnegative(),
  features: z.object({
    scholarshipMatching: z.boolean(),
    aiDocuments: z.boolean(),
    advisor: z.boolean(),
    documentReview: z.boolean(),
  }),
});
export type PlanConfig = z.infer<typeof PlanConfig>;

export const PriceTier = z.object({
  key: z.string(),
  currency: z.string().length(3),
  /** ISO country codes this tier applies to; empty = default tier. */
  countries: z.array(z.string().length(2)),
  /** plan -> period -> minor units */
  prices: z.record(z.string(), z.object({ monthly: z.number().int(), season: z.number().int() })),
});
export type PriceTier = z.infer<typeof PriceTier>;

export interface PlanCatalog {
  plans: Record<PlanKey, PlanConfig>;
  tiers: PriceTier[];
  /** Beta/open-access flag (legacy global ai_access). 'open' = budget not enforced. */
  aiAccessMode: "open" | "limited";
}

export interface Subscription {
  id: string;
  userId: string;
  plan: Exclude<PlanKey, "free">;
  periodKind: PeriodKind;
  startsAt: Date;
  endsAt: Date;
  status: "active" | "canceled" | "expired";
  orderId?: string;
  /** Set when granted by an admin or migrated from legacy rather than paid. */
  source: "payment" | "admin_grant" | "legacy_migration";
}

export const UsageKind = z.enum(["llm", "sms"]);

export const UsageRecordInput = z.object({
  /** Idempotency reference (message id, call id). Replays do not double count. */
  ref: z.string().min(1),
  userId: z.string(),
  kind: UsageKind,
  /** AI task key for llm, e.g. chat.main; notification key for sms. */
  feature: z.string(),
  conversationId: z.string().optional(),
  provider: z.string().default("unknown"),
  model: z.string().default("unknown"),
  tokensIn: z.number().int().nonnegative().default(0),
  tokensOut: z.number().int().nonnegative().default(0),
  /** SMS segments. */
  units: z.number().int().nonnegative().default(1),
  costMicroUsd: z.number().int().nonnegative(),
  currency: z.string().optional(),
  country: z.string().optional(),
  latencyMs: z.number().int().nonnegative().default(0),
  success: z.boolean().default(true),
  fallbackUsed: z.boolean().default(false),
  errorClass: z.string().optional(),
  at: z.date().optional(),
});
export type UsageRecordInput = z.input<typeof UsageRecordInput>;
export type UsageRecord = z.output<typeof UsageRecordInput> & { id: string; plan: PlanKey; at: Date };

export type UpgradeFeature = "scholarshipMatching" | "aiDocuments" | "advisor" | "sms" | "aiBudget" | "documents";

/** Returned by gated tools instead of data when a feature is not included (REBUILD_PLAN §3). */
export interface UpgradeHint {
  feature: UpgradeFeature;
  reason: string;
  requiredPlan: "pro" | "premium";
  ctaHref: string;
}
