import { z } from "zod";

// TODO(contracts): reconcile with src/contracts/billing when WS-0 adopts these shapes.

export const PlanKey = z.enum(["free", "pro", "premium"]);
export type PlanKey = z.infer<typeof PlanKey>;

export const PeriodKind = z.enum(["monthly", "season"]);
export type PeriodKind = z.infer<typeof PeriodKind>;

/** Money is always integer minor units (or micro-USD for AI cost). Never float. */
export const PlanConfig = z.object({
  key: PlanKey,
  name: z.string(),
  documents: z.object({
    /** null = fair-use unlimited. */
    limit: z.number().int().nonnegative().nullable(),
    revisionsPerDocument: z.number().int().nonnegative(),
    /** free: a lifetime starter allowance instead of a renewing one. */
    lifetime: z.boolean().default(false),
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
  /** AI task key for llm, e.g. chat.main; 'sms.reminder' for sms. */
  feature: z.string(),
  conversationId: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  tokensIn: z.number().int().nonnegative().default(0),
  tokensOut: z.number().int().nonnegative().default(0),
  /** SMS segments / units. */
  units: z.number().int().nonnegative().default(1),
  costMicroUsd: z.number().int().nonnegative(),
  currency: z.string().optional(),
  country: z.string().optional(),
  latencyMs: z.number().int().nonnegative().optional(),
  success: z.boolean().default(true),
  fallbackUsed: z.boolean().default(false),
  errorClass: z.string().optional(),
  at: z.date().optional(),
});
export type UsageRecordInput = z.input<typeof UsageRecordInput>;
export type UsageRecord = z.output<typeof UsageRecordInput> & { id: string; plan: PlanKey; at: Date };

export type UpgradeFeature = "scholarshipMatching" | "aiDocuments" | "advisor" | "sms" | "aiBudget" | "documents";

export interface UpgradeHint {
  feature: UpgradeFeature;
  reason: string;
  requiredPlan: "pro" | "premium";
  ctaHref: string;
}

export interface Entitlements {
  userId: string;
  plan: PlanKey;
  periodEndsAt: Date | null;
  aiAccessMode: "open" | "limited";
  features: {
    scholarshipMatching: boolean;
    aiDocuments: boolean;
    advisor: boolean;
    documentReview: boolean;
  };
  aiBudget: {
    limitMicroUsd: number;
    usedMicroUsd: number;
    remainingMicroUsd: number;
    resetsAt: Date;
    exhausted: boolean;
  };
  documents: {
    /** null = fair-use unlimited. */
    limit: number | null;
    used: number;
    remaining: number | null;
    /** null for the lifetime starter allowance. */
    resetsAt: Date | null;
    revisionsPerDocument: number;
  };
  channels: {
    email: true;
    inApp: true;
    sms: boolean;
    smsMonthlyCap: number;
    smsUsed: number;
    smsResetsAt: Date;
  };
}

export type DocTarget = { type: "program_edition" | "scholarship_edition"; id: string };

export type ConsumeSlotResult =
  | { ok: true; status: "consumed" | "already_consumed"; slotId: string; entitlements: Entitlements }
  | { ok: false; status: "not_entitled" | "limit_reached"; upgrade: UpgradeHint };

export type ConsumeRevisionResult =
  | { ok: true; revisionsUsed: number; revisionsLeft: number }
  | { ok: false; status: "no_slot" | "revisions_exhausted"; upgrade?: UpgradeHint };

export type BudgetDecision =
  | { allowed: true; degrade: false; lowBudget: boolean; remainingMicroUsd: number }
  | {
      allowed: false;
      degrade: true;
      /** Shown at most once per budget period; later calls carry null. */
      upgradeOffer: UpgradeHint | null;
      remainingMicroUsd: 0;
    };
