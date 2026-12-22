import type { ModuleDeps } from "@/server/ports";
import { AiNotConfigured, type AiRun } from "./extraction";

type AiRunFn = ModuleDeps["aiRun"];

export class RunBudgetExceeded extends Error {
  constructor(public spentMicro: number, public capMicro: number) {
    super(`AI run budget exceeded: ${spentMicro} > ${capMicro} micro-USD`);
    this.name = "RunBudgetExceeded";
  }
}

export interface RunBudgetState { capMicroUsd: number; spentMicroUsd: number }

const NOT_CONFIGURED = new Set(["AI_DISABLED", "NO_ROUTE", "NO_AVAILABLE_MODEL", "NO_HANDLER", "UNKNOWN_TASK"]);

/**
 * Adapt the gateway's `ai.run` (module API: {output, meta}) to the extraction orchestrator's AiRun.
 * Keeps the per-run cost cap (checked before each call, summed from reported usage) and maps
 * "no route / no key / disabled" to AiNotConfigured so the UI can say so instead of failing.
 */
export function makeAiRun(run: AiRunFn, budget?: RunBudgetState, plan: "free" | "pro" | "premium" = "free"): AiRun {
  return async (task, input) => {
    if (budget && budget.spentMicroUsd >= budget.capMicroUsd) throw new RunBudgetExceeded(budget.spentMicroUsd, budget.capMicroUsd);
    try {
      // The adapter owns the cap: it sums reported usage itself (no runBudget passed, so nothing is counted twice).
      const r = await run(task as Parameters<AiRunFn>[0], input, { userId: null, plan });
      const micro = r.meta.costMicroUsd;
      if (budget) budget.spentMicroUsd += micro;
      return { output: r.output, costUsd: micro / 1_000_000, model: r.meta.modelId, promptVersion: r.meta.promptVersion };
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      if ((e as { name?: string })?.name === "GatewayError" && code && NOT_CONFIGURED.has(code)) throw new AiNotConfigured();
      throw e;
    }
  };
}
