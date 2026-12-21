import type { BillingService } from "./service";
import type { PlanKey } from "./types";

/** Shapes WS-N's gateway calls (ai/gateway.ts BudgetPort). Costs are integer micro-USD. */
export interface GatewayUsage {
  id: string;
  at: Date;
  taskKey: string;
  modelId: string;
  providerId: string;
  userId: string | null;
  plan: PlanKey;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  success: boolean;
  fallbackUsed: boolean;
  attempts?: number;
  errorClass?: string;
  conversationId?: string;
}

export interface BudgetPort {
  checkBudget(q: { userId: string | null; plan: PlanKey; taskKey: string; estimatedCostMicroUsd: number }): Promise<{ allowed: boolean; reason?: string }>;
  recordUsage(u: GatewayUsage): Promise<void>;
}

/**
 * Adapter wiring BillingService into the AI gateway. Anonymous calls
 * (userId null) are allowed here; the gateway's own global ceiling and per-run
 * caps apply. When not allowed, the gateway degrades to knowledge-base answers.
 */
export function createBudgetPort(billing: BillingService): BudgetPort {
  return {
    async checkBudget({ userId, estimatedCostMicroUsd }) {
      if (!userId) return { allowed: true };
      const r = await billing.checkBudget(userId, estimatedCostMicroUsd);
      return r.allowed ? { allowed: true } : { allowed: false, reason: r.upgradeOffer?.message ?? "ai_budget_exhausted" };
    },
    async recordUsage(u) {
      if (!u.userId) return;
      await billing.recordUsage({
        ref: u.id, userId: u.userId, kind: "llm", feature: u.taskKey, conversationId: u.conversationId,
        provider: u.providerId, model: u.modelId, tokensIn: u.inputTokens, tokensOut: u.outputTokens,
        costMicroUsd: u.costMicroUsd, latencyMs: u.latencyMs, success: u.success, fallbackUsed: u.fallbackUsed,
        errorClass: u.errorClass, at: u.at,
      });
    },
  };
}
