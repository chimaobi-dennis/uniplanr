import { z } from "zod";
import { DEFAULT_PLAN_CATALOG } from "../plans";
import type { PlanCatalogRepository, SubscriptionStore } from "../stores";
import { PlanConfig, type PlanCatalog, type PlanKey, type PriceTier, type Subscription } from "../types";
import { isUuid, type Db } from "./util";

const KEYS: PlanKey[] = ["free", "pro", "premium"];

/** The `plan.entitlements` JSON as seeded by WS-A (and written back by the admin): data, not code. */
const Entitlements = z
  .object({
    documents: z.object({ perPeriod: z.number().int().nullable().optional(), starter: z.number().int().optional(), revisions: z.number().int().optional() }).optional(),
    sms: z.object({ monthlyCap: z.number().int().optional() }).optional(),
    aiBudgetMicros: z.number().int().optional(),
    scholarships: z.enum(["teaser", "full"]).optional(),
    advisor: z.boolean().optional(),
    documentReview: z.boolean().optional(),
  })
  .passthrough();

export function planFromRow(key: PlanKey, name: string, json: unknown): PlanConfig {
  const d = DEFAULT_PLAN_CATALOG.plans[key];
  const e = Entitlements.safeParse(json);
  if (!e.success) return { ...d, name };
  const v = e.data;
  const free = key === "free";
  const perPeriod = v.documents?.perPeriod;
  const limit = free ? (v.documents?.starter ?? d.documents.limit) : perPeriod === undefined ? d.documents.limit : perPeriod;
  return PlanConfig.parse({
    key,
    name,
    documents: { limit, revisionsPerDocument: v.documents?.revisions ?? d.documents.revisionsPerDocument, lifetime: free },
    smsMonthlyCap: v.sms?.monthlyCap ?? d.smsMonthlyCap,
    aiBudgetMicroUsd: v.aiBudgetMicros ?? d.aiBudgetMicroUsd,
    features: {
      scholarshipMatching: v.scholarships ? v.scholarships === "full" : d.features.scholarshipMatching,
      aiDocuments: limit === null || limit > 0, // Free: true while its starter document is configured (limit 1), false if an admin sets it to 0
      advisor: v.advisor ?? d.features.advisor,
      documentReview: v.documentReview ?? v.advisor ?? d.features.documentReview,
    },
  });
}

export function planToJson(c: PlanConfig): Record<string, unknown> {
  const free = c.key === "free";
  return {
    documents: { perPeriod: free ? 0 : c.documents.limit, starter: free ? (c.documents.limit ?? 0) : 0, revisions: c.documents.revisionsPerDocument },
    sms: { monthlyCap: c.smsMonthlyCap },
    channels: c.smsMonthlyCap > 0 ? ["sms", "email", "inapp"] : ["email", "inapp"],
    aiBudgetMicros: c.aiBudgetMicroUsd,
    scholarships: c.features.scholarshipMatching ? "full" : "teaser",
    advisor: c.features.advisor,
    documentReview: c.features.documentReview,
  };
}

const AI_MODE_KEY = "billing.ai_access_mode";

export class PrismaPlanCatalog implements PlanCatalogRepository {
  constructor(private db: Db) {}

  async get(): Promise<PlanCatalog> {
    const rows = await this.db.plan.findMany({ include: { prices: { where: { active: true } } } });
    const plans = { ...DEFAULT_PLAN_CATALOG.plans };
    const tiers = new Map<string, PriceTier>();
    for (const r of rows) {
      if (!KEYS.includes(r.key as PlanKey)) continue;
      const key = r.key as PlanKey;
      plans[key] = planFromRow(key, r.name, r.entitlements);
      if (key === "free") continue;
      for (const p of r.prices) {
        const tkey = p.region ?? "global";
        const t = tiers.get(tkey) ?? { key: tkey, currency: p.currency, countries: tkey === "global" ? [] : tkey.split(","), prices: {} };
        if (t.currency !== p.currency) continue;
        const cur = (t.prices[key] ??= { monthly: 0, season: 0 });
        if (p.interval === "monthly") cur.monthly = p.amountMinor;
        else cur.season = p.amountMinor;
        tiers.set(tkey, t);
      }
    }
    const mode = await this.db.setting.findUnique({ where: { key: AI_MODE_KEY } });
    const aiAccessMode = mode?.value === "open" ? "open" : "limited";
    const list = [...tiers.values()].filter((t) => Object.values(t.prices).some((p) => p.monthly > 0 || p.season > 0));
    return { plans, tiers: list.some((t) => t.countries.length === 0) ? list : DEFAULT_PLAN_CATALOG.tiers, aiAccessMode };
  }

  async update(config: PlanConfig) {
    await this.db.plan.update({ where: { key: config.key }, data: { name: config.name, entitlements: planToJson(config) as never } });
  }

  async setDefaultPrices(plan: Exclude<PlanKey, "free">, prices: { monthly?: number; season?: number }) {
    const row = await this.db.plan.findUnique({ where: { key: plan }, select: { id: true } });
    if (!row) throw new Error(`Unknown plan ${plan}`);
    const existing = await this.db.planPrice.findFirst({ where: { planId: row.id, region: null, active: true }, select: { currency: true } });
    const currency = existing?.currency ?? "USD";
    for (const [interval, amountMinor] of [["monthly", prices.monthly], ["season_pass", prices.season]] as const) {
      if (amountMinor === undefined) continue;
      const n = await this.db.planPrice.updateMany({ where: { planId: row.id, interval, region: null, active: true }, data: { amountMinor } });
      if (n.count === 0) await this.db.planPrice.create({ data: { planId: row.id, interval, currency, amountMinor, region: null, active: true } });
    }
  }

  async setAiAccessMode(mode: "open" | "limited") {
    await this.db.setting.upsert({ where: { key: AI_MODE_KEY }, create: { key: AI_MODE_KEY, value: mode }, update: { value: mode } });
  }
}

const STATUS_OUT: Record<string, Subscription["status"]> = { active: "active", trialing: "active", past_due: "active", canceled: "canceled", expired: "expired" };
const STATUS_IN: Record<Subscription["status"], "active" | "canceled" | "expired"> = { active: "active", canceled: "canceled", expired: "expired" };
const SOURCE_OUT: Record<string, Subscription["source"]> = { paid: "payment", admin_grant: "admin_grant", trial: "admin_grant", legacy_migration: "legacy_migration" };
const SOURCE_IN: Record<Subscription["source"], "paid" | "admin_grant" | "legacy_migration"> = { payment: "paid", admin_grant: "admin_grant", legacy_migration: "legacy_migration" };
const FAR = new Date("9999-12-31T00:00:00.000Z");

export class PrismaSubscriptions implements SubscriptionStore {
  constructor(private db: Db) {}

  async listForUser(userId: string): Promise<Subscription[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.db.subscription.findMany({ where: { userId }, include: { plan: { select: { key: true } } } });
    return rows
      .filter((r) => r.plan.key === "pro" || r.plan.key === "premium")
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        plan: r.plan.key as "pro" | "premium",
        periodKind: r.periodKind === "season_pass" ? ("season_pass" as const) : ("monthly" as const),
        startsAt: r.currentPeriodStart,
        endsAt: r.currentPeriodEnd ?? FAR,
        status: STATUS_OUT[r.status] ?? "active",
        orderId: r.orderId ?? undefined,
        source: SOURCE_OUT[r.source] ?? "payment",
      }));
  }

  async put(sub: Subscription) {
    const plan = await this.db.plan.findUnique({ where: { key: sub.plan }, select: { id: true } });
    if (!plan) throw new Error(`Plan ${sub.plan} is not seeded`);
    const data = {
      userId: sub.userId,
      planId: plan.id,
      status: STATUS_IN[sub.status],
      source: SOURCE_IN[sub.source],
      orderId: isUuid(sub.orderId) ? sub.orderId : null,
      periodKind: sub.periodKind,
      currentPeriodStart: sub.startsAt,
      currentPeriodEnd: sub.endsAt,
      canceledAt: sub.status === "active" ? null : new Date(),
    };
    if (isUuid(sub.id)) await this.db.subscription.upsert({ where: { id: sub.id }, create: { id: sub.id, ...data }, update: data });
    else await this.db.subscription.create({ data });
  }
}
