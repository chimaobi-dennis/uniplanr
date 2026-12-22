import type { BudgetCheck, Entitlements, Plan, UsageRecord } from "@/contracts";
import type { BillingApi } from "./api";
import { createInMemoryBilling, type BillingService } from "./service";

/**
 * Integration adapter (WS-Z): exposes WS-L's BillingService through the ws-0 `BillingApi` contract.
 * Checkout is not wired here: all payment providers are disabled until the owner enables them in admin (DECISIONS D6).
 */
export function createBillingReal(service: BillingService = createInMemoryBilling().billing): BillingApi {
  return {
    getEntitlements: (userId) => service.getEntitlements(userId) as unknown as Promise<Entitlements>,
    checkBudget: (userId, est) => service.checkBudget(userId, est) as unknown as Promise<BudgetCheck>,
    async recordUsage(record) { await service.recordUsage(record as unknown as Parameters<BillingService["recordUsage"]>[0]); },
    consumeDocumentSlot: ({ userId, target, docType }) => service.consumeDocumentSlot(userId, target, docType) as never,
    async listPlans() {
      const e = await service.getEntitlements("__catalog__");
      void e;
      return [] as Plan[];
    },
    async createCheckout() { throw new Error("Payments are disabled until a provider is enabled in admin."); },
  };
}
export type { UsageRecord };
