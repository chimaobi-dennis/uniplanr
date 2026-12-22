import type { BudgetCheck, Entitlements, Plan, PlanKey } from "@/contracts";
import { globalSingleton } from "../_shared/singleton";
import type { BillingApi } from "./api";
import { createInMemoryBilling, type BillingService } from "./service";
import { resolveTier } from "./plans";

/**
 * Integration adapter (WS-Z): the WS-L `BillingService` behind the ws-0 `BillingApi` contract, on in-memory stores
 * until Prisma stores are wired by `configureBilling`. Checkout is not wired: every payment provider stays disabled
 * until the owner enables one in admin (DECISIONS D6).
 */
const shared = () => globalSingleton("billing.real.inmemory", () => createInMemoryBilling());

export function createBillingReal(service?: BillingService): BillingApi {
  const svc = () => service ?? shared().billing;
  return {
    getEntitlements: (userId) => svc().getEntitlements(userId) as unknown as Promise<Entitlements>,
    checkBudget: (userId, est) => svc().checkBudget(userId, est) as unknown as Promise<BudgetCheck>,
    async recordUsage(record) { await svc().recordUsage(record as unknown as Parameters<BillingService["recordUsage"]>[0]); },
    consumeDocumentSlot: ({ userId, target, docType }) => svc().consumeDocumentSlot(userId, target, docType) as never,
    async listPlans() {
      const catalog = await shared().deps.catalog.get();
      const tier = resolveTier(catalog.tiers, null);
      return (Object.keys(catalog.plans) as PlanKey[]).map((key): Plan => {
        const p = catalog.plans[key];
        const price = tier.prices[key];
        return {
          key, name: p.name,
          prices: price && (price.monthly || price.season)
            ? [
                { period: "monthly", price: { amountMinor: price.monthly, currency: tier.currency } },
                { period: "season_pass", price: { amountMinor: price.season, currency: tier.currency } },
              ]
            : [],
          features: p.features,
          limits: { documentsPerPeriod: p.documents.limit, revisionsPerDocument: p.documents.revisionsPerDocument, aiBudgetMicroUsd: p.aiBudgetMicroUsd, smsMonthlyCap: p.smsMonthlyCap },
        } as Plan;
      });
    },
    async createCheckout() { throw new Error("Payments are disabled until a payment provider is enabled in admin."); },
  };
}
