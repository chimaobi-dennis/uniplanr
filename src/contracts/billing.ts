import { z } from "zod";
import { CountryCodeSchema, CurrencyCodeSchema, IdSchema, InstantSchema, MoneySchema } from "./common";
import { DocumentTargetSchema, DocumentTypeKeySchema } from "./document-context";

export const PlanKeySchema = z.enum(["free", "pro", "premium"]);
export type PlanKey = z.infer<typeof PlanKeySchema>;

/** AI/SMS money is integer micro-USD (1e-6 USD). Never floats. */
export const MicroUsdSchema = z.number().int();

export const FeaturesSchema = z.object({
  /** false = teaser count only. */
  scholarshipMatching: z.boolean(),
  aiDocuments: z.boolean(),
  advisor: z.boolean(),
  documentReview: z.boolean(),
});
export type Features = z.infer<typeof FeaturesSchema>;

/** Single source of truth for "can this user do X". Enforced server-side; UI only reflects it. */
export const EntitlementsSchema = z.object({
  userId: IdSchema,
  plan: PlanKeySchema,
  periodEndsAt: InstantSchema.nullable(),
  /** Beta/open-access flag replacing legacy ai_access (LEGACY_PARITY M12). */
  aiAccessMode: z.enum(["open", "limited"]),
  features: FeaturesSchema,
  aiBudget: z.object({
    limitMicroUsd: MicroUsdSchema,
    usedMicroUsd: MicroUsdSchema,
    remainingMicroUsd: MicroUsdSchema,
    resetsAt: InstantSchema,
    exhausted: z.boolean(),
  }),
  documents: z.object({
    /** null = fair-use unlimited. */
    limit: z.number().int().nonnegative().nullable(),
    used: z.number().int().nonnegative(),
    remaining: z.number().int().nonnegative().nullable(),
    resetsAt: InstantSchema,
    revisionsPerDocument: z.number().int().nonnegative(),
  }),
  channels: z.object({
    email: z.literal(true),
    inApp: z.literal(true),
    sms: z.boolean(),
    smsMonthlyCap: z.number().int().nonnegative(),
    smsUsed: z.number().int().nonnegative(),
    smsResetsAt: InstantSchema,
  }),
});
export type Entitlements = z.infer<typeof EntitlementsSchema>;

export const BudgetCheckSchema = z.object({
  allowed: z.boolean(),
  /** When true, chat degrades to knowledge-base/template answers (never mid-answer cutoff). */
  degrade: z.boolean(),
  upgradeOffer: z.object({ requiredPlan: z.enum(["pro", "premium"]), message: z.string() }).nullable(),
});
export type BudgetCheck = z.infer<typeof BudgetCheckSchema>;

export const DocumentSlotResultSchema = z.object({
  ok: z.boolean(),
  /** Idempotent: true when this target+docType already held a slot. */
  alreadyConsumed: z.boolean(),
  remaining: z.number().int().nonnegative().nullable(),
  reason: z.enum(["limit_reached", "not_entitled"]).optional(),
});
export type DocumentSlotResult = z.infer<typeof DocumentSlotResultSchema>;
export const ConsumeDocumentSlotInputSchema = z.object({ userId: IdSchema, target: DocumentTargetSchema, docType: DocumentTypeKeySchema });

/** Metered usage: LLM calls and SMS. Powers budgets (T13) and cost dashboards (E8). */
export const UsageRecordSchema = z.object({
  id: IdSchema,
  userId: IdSchema.nullable(),
  plan: PlanKeySchema,
  kind: z.enum(["llm", "sms"]),
  /** Task key for llm (e.g. "chat.main"), or notification key for sms. */
  feature: z.string(),
  conversationId: IdSchema.optional(),
  provider: z.string(),
  model: z.string(),
  /** SMS: number of message segments; llm: unused. */
  units: z.number().int().nonnegative().optional(),
  ref: z.string().optional(),
  tokensIn: z.number().int().nonnegative().default(0),
  tokensOut: z.number().int().nonnegative().default(0),
  costMicroUsd: MicroUsdSchema,
  latencyMs: z.number().int().nonnegative().default(0),
  success: z.boolean().default(true),
  fallbackUsed: z.boolean().default(false),
  errorClass: z.string().optional(),
  at: InstantSchema,
});
export type UsageRecord = z.infer<typeof UsageRecordSchema>;

// ───────── Plans, pricing, payments (data, not code) ─────────
export const PlanPeriodSchema = z.enum(["monthly", "season_pass"]);

export const PlanSchema = z.object({
  key: PlanKeySchema,
  name: z.string(),
  /** Pricing is data; regional tiers possible. */
  prices: z.array(z.object({ period: PlanPeriodSchema, price: MoneySchema, region: z.string().optional() })).default([]),
  features: FeaturesSchema,
  limits: z.object({
    documentsPerPeriod: z.number().int().nullable(),
    revisionsPerDocument: z.number().int(),
    aiBudgetMicroUsd: MicroUsdSchema,
    smsMonthlyCap: z.number().int(),
  }),
});
export type Plan = z.infer<typeof PlanSchema>;

export const PaymentProviderKeySchema = z.enum(["stripe", "paystack", "flutterwave", "remita"]);
export type PaymentProviderKey = z.infer<typeof PaymentProviderKeySchema>;

export const ProviderCapabilitiesSchema = z.object({
  currencies: z.array(CurrencyCodeSchema),
  countries: z.array(CountryCodeSchema),
  methods: z.array(z.enum(["card", "bank_transfer", "ussd", "mobile_money"])),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const OrderStatusSchema = z.enum(["pending", "paid", "failed", "refunded", "partially_refunded", "disputed"]);
export const OrderSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  plan: PlanKeySchema,
  period: PlanPeriodSchema,
  provider: PaymentProviderKeySchema,
  providerRef: z.string().optional(),
  status: OrderStatusSchema,
  amount: MoneySchema,
  idempotencyKey: z.string(),
  createdAt: InstantSchema,
});
export type Order = z.infer<typeof OrderSchema>;

export const CheckoutSessionSchema = z.object({ orderId: IdSchema, provider: PaymentProviderKeySchema, redirectUrl: z.string().url() });
export type CheckoutSession = z.infer<typeof CheckoutSessionSchema>;
