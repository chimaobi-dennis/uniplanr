import type { PlanKey, UsageRecord } from "@/contracts";
import type { BillingApi } from "./api";
import { fixtureEntitlements, fixturePlans } from "./fixtures";
import { PaymentTermsError } from "./payments/orders";
import { CURRENT_TERMS_VERSION, TERMS_VERSIONS } from "./terms";

/** Simulates each plan; `setPlan(userId, plan)` switches a user. Tracks usage and document slots in memory. */
export function createBillingFake(defaultPlan: PlanKey = "free") {
  const plans = new Map<string, PlanKey>();
  const usage: UsageRecord[] = [];
  const slots = new Map<string, Set<string>>();
  const used = (u: string) => usage.filter((r) => r.userId === u && r.kind === "llm").reduce((a, r) => a + r.costMicroUsd, 0);
  const accepted = new Set<string>();
  const planOf = (u: string) => plans.get(u) ?? defaultPlan;

  const api: BillingApi & { setPlan(userId: string, plan: PlanKey): void; usage: UsageRecord[] } = {
    usage,
    setPlan: (u, p) => void plans.set(u, p),
    async getEntitlements(userId) {
      const e = fixtureEntitlements(userId, planOf(userId));
      const u = used(userId);
      e.aiBudget.usedMicroUsd = u;
      e.aiBudget.remainingMicroUsd = Math.max(0, e.aiBudget.limitMicroUsd - u);
      e.aiBudget.exhausted = e.aiBudget.remainingMicroUsd === 0;
      const n = slots.get(userId)?.size ?? 0;
      e.documents.used = n;
      e.documents.remaining = e.documents.limit === null ? null : Math.max(0, e.documents.limit - n);
      return e;
    },
    async checkBudget(userId, estimate) {
      const e = await api.getEntitlements(userId);
      const allowed = e.aiBudget.remainingMicroUsd >= estimate;
      return { allowed, degrade: !allowed, upgradeOffer: allowed || e.plan === "premium" ? null : { requiredPlan: e.plan === "free" ? "pro" : "premium", message: "Upgrade for a larger AI budget." } };
    },
    async recordUsage(r) { usage.push({ ...r, id: r.id ?? `u${usage.length + 1}` } as UsageRecord); },
    async consumeDocumentSlot({ userId, target, docType }) {
      const e = await api.getEntitlements(userId);
      const key = `${target.type}:${target.id}:${docType}`;
      const set = slots.get(userId) ?? new Set<string>();
      if (set.has(key)) return { ok: true, alreadyConsumed: true, remaining: e.documents.remaining };
      if (!e.features.aiDocuments && e.documents.limit === 0) return { ok: false, alreadyConsumed: false, remaining: 0, reason: "not_entitled" };
      if (e.documents.remaining !== null && e.documents.remaining <= 0) return { ok: false, alreadyConsumed: false, remaining: 0, reason: "limit_reached" };
      set.add(key); slots.set(userId, set);
      return { ok: true, alreadyConsumed: false, remaining: e.documents.remaining === null ? null : e.documents.remaining - 1 };
    },
    async listPlans() { return fixturePlans; },
    async termsStatus(userId) {
      const t = TERMS_VERSIONS.find((x) => x.version === CURRENT_TERMS_VERSION)!;
      return { version: t.version, title: t.title, sections: t.sections, accepted: accepted.has(userId) };
    },
    async acceptTerms(userId) { accepted.add(userId); },
    async paymentsAvailable() { return true; },
    async createCheckout(userId, plan, period) {
      if (!accepted.has(userId)) throw new PaymentTermsError();
      return { orderId: `order_${userId}_${plan}_${period}`, provider: "stripe", redirectUrl: "https://example.test/checkout" };
    },
  };
  return api;
}
