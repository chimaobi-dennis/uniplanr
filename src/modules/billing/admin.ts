import { z } from "zod";
import type { BillingService } from "./service";
import type { OrderService } from "./payments/orders";
import type { ProviderConfigService, ProviderSettings } from "./payments/config";
import type { PlanCatalogRepository } from "./stores";
import { PlanConfig, type PlanKey } from "./types";
import type { PaymentProvider, PaymentProviderKey, ProviderMode } from "./payments/types";

/**
 * Admin-facing facade for WS-J1 (BillingAdminPort). RBAC (`billing.*`
 * permissions, 2FA, recent login) and audit of plan changes are enforced by the
 * caller; credential changes are audited here via ProviderConfigService.
 * Credentials are write-only: nothing here returns a key.
 */
export class BillingAdmin {
  constructor(
    private d: {
      billing: BillingService;
      orders: OrderService;
      providers: ProviderConfigService;
      catalog: PlanCatalogRepository;
      adapters: () => Promise<Partial<Record<PaymentProviderKey, PaymentProvider>>>;
    },
  ) {}

  async listPlans() {
    return (await this.d.catalog.get()).plans;
  }

  /** Plans and price tiers as stored (the admin Plans page shows the default tier). */
  catalog() {
    return this.d.catalog.get();
  }
  /** Default-tier prices in minor units. */
  async setPlanPrices(key: Exclude<PlanKey, "free">, prices: { monthly?: number; season?: number }) {
    for (const v of [prices.monthly, prices.season]) if (v !== undefined) z.number().int().nonnegative().parse(v);
    await this.d.catalog.setDefaultPrices(key, prices);
  }

  async updatePlan(key: PlanKey, patch: Partial<Omit<PlanConfig, "key">>) {
    const cat = await this.d.catalog.get();
    const next = PlanConfig.parse({ ...cat.plans[key], ...patch, key });
    await this.d.catalog.update(next);
    return next;
  }

  listOrders: OrderService["listOrders"] = (f) => this.d.orders.listOrders(f);
  refund = (orderId: string, amountMinor: number | null) => this.d.orders.refund(orderId, amountMinor);

  async grantDocumentSlots(userId: string, count: number, expiresAt: Date | null = null) {
    z.number().int().positive().max(1000).parse(count);
    await this.d.billing.grantDocuments(userId, count, expiresAt);
  }
  /** Compensation/migration: plan time without a payment. */
  grantPlanTime(userId: string, plan: "pro" | "premium", days: number) {
    z.number().int().positive().max(730).parse(days);
    return this.d.billing.activateSubscription({ userId, plan, periodKind: "monthly", source: "admin_grant", days });
  }

  setProviderKeys = (actorId: string, provider: PaymentProviderKey, mode: ProviderMode, keys: { secretKey: string; webhookSecret?: string; publicKey?: string; extra?: Record<string, string> }) =>
    this.d.providers.setCredentials(actorId, provider, mode, keys);
  updateProviderSettings = (actorId: string, s: ProviderSettings) => this.d.providers.updateSettings(actorId, s);
  /** Masked: presence, mode, last-4 hint, credential source. */
  providerStatus = () => this.d.providers.publicStatus();

  async testConnection(provider: PaymentProviderKey) {
    const a = (await this.d.adapters())[provider];
    return a ? a.testConnection() : { ok: false, detail: "Provider not configured" };
  }
}
