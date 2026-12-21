import { createInMemoryBilling, type BillingDeps } from "./service";
import type { PlanKey } from "./types";

/**
 * Fake that can simulate each plan: `fake.setPlan("u1", "pro")`.
 * For tests of every gated tool and route (T11): loop over ["free","pro","premium"].
 */
export function createFakeBilling(opts: Partial<BillingDeps> = {}) {
  const { billing, deps, catalog } = createInMemoryBilling(opts);
  const now = () => (deps.now ?? (() => new Date()))();
  return {
    billing,
    deps,
    catalog,
    async setPlan(userId: string, plan: PlanKey, periodKind: "monthly" | "season_pass" = "monthly") {
      if (plan === "free") return;
      await billing.activateSubscription({
        userId, plan, periodKind, source: "admin_grant",
        startsAt: new Date(now().getTime() - 60_000),
      });
    },
    /** Burn the AI budget to simulate exhaustion. */
    async exhaustBudget(userId: string) {
      const e = await billing.getEntitlements(userId);
      await billing.recordUsage({ ref: `exhaust-${Math.random()}`, userId, kind: "llm", feature: "test", costMicroUsd: e.aiBudget.remainingMicroUsd + 1 });
    },
    setAiAccessMode(mode: "open" | "limited") {
      catalog.catalog.aiAccessMode = mode;
    },
  };
}
