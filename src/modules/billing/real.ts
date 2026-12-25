import { randomUUID } from "node:crypto";
import type { Plan, UsageRecord } from "@/contracts";
import { resolveTier } from "./plans";
import { globalSingleton } from "@/modules/_shared/singleton";
import type { BillingApi } from "./api";
import { createRuntime, memoryStores, type BillingRuntime } from "./runtime";
import { PaymentTermsError } from "./payments/orders";
import { CURRENT_TERMS_VERSION, TERMS_VERSIONS } from "./terms";

const holder = () => globalSingleton("billing.runtime", () => ({ rt: null as BillingRuntime | null }));

/** The configured runtime, or an in-memory one until `configureBilling` runs (memory mode, tests). */
export function getBillingRuntime(): BillingRuntime {
  const h = holder();
  return (h.rt ??= createRuntime({ stores: memoryStores() }));
}
export function setBillingRuntime(rt: BillingRuntime | null): void {
  holder().rt = rt;
}

const appUrl = () => process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export function createBillingReal(): BillingApi {
  return {
    get admin() { return getBillingRuntime().admin; },
    getEntitlements: (userId) => getBillingRuntime().billing.getEntitlements(userId),
    checkBudget: (userId, estimate) => getBillingRuntime().billing.checkBudget(userId, estimate),
    async recordUsage(r: Omit<UsageRecord, "id"> & { id?: string }) {
      if (!r.userId) return; // anonymous calls are bounded by the gateway's own ceilings
      await getBillingRuntime().billing.recordUsage({
        ref: r.ref ?? r.id ?? randomUUID(), userId: r.userId, kind: r.kind, feature: r.feature, conversationId: r.conversationId,
        provider: r.provider, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut, units: r.units ?? 1, costMicroUsd: r.costMicroUsd,
        latencyMs: r.latencyMs, success: r.success, fallbackUsed: r.fallbackUsed, errorClass: r.errorClass, at: new Date(r.at),
      });
    },
    consumeDocumentSlot: ({ userId, target, docType }) => getBillingRuntime().billing.consumeDocumentSlot(userId, target, docType),
    async listPlans(country?: string | null): Promise<Plan[]> {
      const cat = await getBillingRuntime().stores.catalog.get();
      const tiers = country === undefined ? cat.tiers : [resolveTier(cat.tiers, country ?? "")]; // undefined: every tier (staff); otherwise the one this visitor pays in
      return (["free", "pro", "premium"] as const).map((key) => {
        const p = cat.plans[key];
        return {
          key, name: p.name,
          prices: key === "free" ? [] : tiers.flatMap((t) => {
            const pr = t.prices[key];
            if (!pr) return [];
            const region = country === undefined && t.countries.length ? t.key : undefined;
            return [
              ...(pr.monthly > 0 ? [{ period: "monthly" as const, price: { amountMinor: pr.monthly, currency: t.currency }, region }] : []),
              ...(pr.season > 0 ? [{ period: "season_pass" as const, price: { amountMinor: pr.season, currency: t.currency }, region }] : []),
            ];
          }),
          features: { ...p.features },
          limits: { documentsPerPeriod: p.documents.limit, revisionsPerDocument: p.documents.revisionsPerDocument, aiBudgetMicroUsd: p.aiBudgetMicroUsd, smsMonthlyCap: p.smsMonthlyCap },
        };
      });
    },
    async termsStatus(userId) {
      const rt = getBillingRuntime();
      const t = TERMS_VERSIONS.find((x) => x.version === CURRENT_TERMS_VERSION)!;
      return { version: t.version, title: t.title, sections: t.sections, accepted: await rt.terms.hasAcceptedCurrent(userId) };
    },
    async acceptTerms(userId, context) { await getBillingRuntime().terms.accept(userId, CURRENT_TERMS_VERSION, context); },
    async paymentsAvailable(country) { return getBillingRuntime().orders.canCheckout(country); },
    async createCheckout(userId, plan, period, country) {
      const rt = getBillingRuntime();
      const who = await rt.contact(userId);
      if (!who) throw new Error("User not found");
      // One key per user, plan and day so repeated clicks share an order. A failed or expired checkout does not block the rest of the
      // day: OrderService moves to the next key in the series and asks the provider for a new session.
      const day = rt.now().toISOString().slice(0, 10);
      const c = country ?? who.country ?? "";
      const r = await rt.orders.createCheckout({
        userId, email: who.email, plan, period, country: c, idempotencyKey: `${userId}:${plan}:${period}:${c}:${day}`,
        successUrl: `${appUrl()}/upgrade/success`, cancelUrl: `${appUrl()}/upgrade?cancelled=1`,
      });
      return { orderId: r.order.id, provider: r.order.provider, redirectUrl: r.redirectUrl };
    },
  };
}

/** The credential vault: encrypted, expiring, revealed only to the student or their assigned advisor. */
export function getPortalVault() { return getBillingRuntime().vault; }

/**
 * Port for the admin advisor workspace: shows the shared login to the ASSIGNED advisor only (the vault refuses everyone else, support and
 * admin staff included), with 2FA and a reason, and writes its own audit event. Returns text for one-time display, never stored.
 */
export function createAdvisorReveal() {
  return {
    async reveal(studentId: string, advisorId: string, opts: { reason: string; twoFactorVerified: boolean }): Promise<string> {
      const rt = getBillingRuntime();
      const rec = (await rt.stores.portal.listAll()).find((r) => r.studentId === studentId && r.expiresAt > rt.now());
      if (!rec) throw new Error("No active shared access");
      const login = await rt.vault.reveal({ id: advisorId, role: "advisor", twoFactorVerified: opts.twoFactorVerified }, studentId, rec.applicationId, opts.reason);
      return `Username: ${login.username}\nPassword: ${login.password}`;
    },
  };
}

export { PaymentTermsError };
