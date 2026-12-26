/**
 * Public API of the AI gateway (WS-N). Other modules import ONLY from here.
 *
 *   ai.registerHandler("notify.personalize", { promptVersion, inputSchema, outputSchema, build })   // once, at module load
 *   const { output, usage, model } = await ai.run("notify.personalize", input, { userId, plan })      // native result
 *   getAi().run(task, input, { userId, plan })                                                         // contract AiApi ({output, meta})
 */
import { selectModule } from "../_shared/select";
import { createAiFake } from "./fake";
import { createAiReal } from "./real";
import { createEnvAdapterResolver } from "./adapters/ai-sdk";
import { createAdapterResolver } from "./credentials";
import { createAiAdmin } from "./admin";
import type { GoldenSource } from "./admin";
import { defaultGoldenSource } from "./golden";
import { keyringFromEnv } from "@/lib/crypto";
import type { GatewayDeps, BudgetPort } from "./gateway";
import { InMemoryAiRegistry } from "./registry/memory";
import { SqlAiRegistry } from "./registry/sql";
import { sqlFromPrisma } from "./registry/sql-port";
import type { AiRegistryRepository } from "./registry/repository";
import { seedRegistry } from "./seed";
import { gatewayDeps, getGateway, installGateway, registerHandler, whenReady } from "./state";
import type { UsageRecord } from "./types";

export type { AiApi, AiRunResult, AiStreamEvent } from "./api";
export { createAiFake } from "./fake";
export { fixtureTasks } from "./fixtures";
export { createAiReal } from "./real";
/** Resolve the contract API (MODULE_AI=fake|real). */
export const getAi = selectModule("ai", { fake: () => createAiFake(), real: () => createAiReal() });
export { getGateway };
export { createGateway, costMicroUsd } from "./gateway";
export type { Gateway, GatewayDeps, TaskHandler, BudgetPort, StreamEvent, RunOptions } from "./gateway";
export { createAiAdmin, jsonlGoldenSource, openRouterModelsSchema } from "./admin";
export type { AiAdmin, GoldenCase, GoldenSource } from "./admin";
export { listTasks, getTask, TASK_CATALOGUE } from "./tasks";
export type { TaskSpec, LatencyClass } from "./tasks";
export { GatewayError, ProviderError, classifyError } from "./errors";
export type { ErrorClass, GatewayErrorCode } from "./errors";
export { InMemoryAiRegistry } from "./registry/memory";
export type { AiRegistryRepository, UsageFilter } from "./registry/repository";
export { validateRouteConfig } from "./registry/validate";
export { FakeProvider } from "./adapters/fake";
export { createEnvAdapterResolver } from "./adapters/ai-sdk";
export { createAdapterResolver, sealProviderKey } from "./credentials";
export { SqlAiRegistry, idFor } from "./registry/sql";
export { sqlFromPrisma, sqlFromPglite } from "./registry/sql-port";
export type { SqlPort } from "./registry/sql-port";
export type { ProviderAdapter } from "./adapters/types";
export { redact } from "./privacy";
export { seedRegistry, SEED_MODELS, SEED_PROVIDERS } from "./seed";
export * from "./types";


/** Wire a custom gateway (tests, scripts). The composition root uses configureAi(deps). */
export function configureGateway(deps: GatewayDeps) { return installGateway(deps); }

/** Billing's BudgetPort has Date timestamps and non-null ids; map the gateway's UsageRecord onto it. */
function budgetFromBilling(port: { checkBudget(q: { userId: string | null; plan: never; taskKey: string; estimatedCostMicroUsd: number }): Promise<{ allowed: boolean; reason?: string }>; recordUsage(u: never): Promise<void> }): BudgetPort {
  return {
    checkBudget: (q) => port.checkBudget(q as never),
    recordUsage: (u: UsageRecord) => port.recordUsage({
      id: u.id, at: new Date(u.at), taskKey: u.taskKey, modelId: u.modelId ?? "", providerId: u.providerId ?? "", userId: u.userId, plan: u.plan ?? "free",
      inputTokens: u.inputTokens, outputTokens: u.outputTokens, costMicroUsd: u.costMicroUsd, latencyMs: u.latencyMs, success: u.success,
      fallbackUsed: u.fallbackUsed, attempts: u.attempts, errorClass: u.errorClass ?? undefined, conversationId: undefined,
    } as never),
  };
}

import { logger as structuredLogger } from "@/lib/log/logger";
/** Gateway events (ai.call, ai.breaker.open) go to the structured, redacting logger unless a caller injects its own. Prompts and outputs are never in these fields. */
const structuredGatewayLogger = { info: (e: string, f: Record<string, unknown>) => structuredLogger.info(e, f), warn: (e: string, f: Record<string, unknown>) => structuredLogger.warn(e, f) };

/** Subset of the composition root's ModuleDeps this module needs (structural: no import of src/server). */
interface AiModuleDeps { db: unknown | null; apis: Record<string, unknown>; now: () => Date; logger?: GatewayDeps["logger"] }

/**
 * Called by the composition root (src/server/container.ts). With a database: Prisma-backed registry (seeded when empty);
 * without: process-wide in-memory registry. Keys come from the env vars named by provider records (ANTHROPIC_API_KEY,
 * OPENROUTER_API_KEY) or the encrypted key an admin pasted in the console; never logged.
 */
export async function configureAi(deps: AiModuleDeps): Promise<void> {
  let repo: AiRegistryRepository;
  if (deps.db) repo = new SqlAiRegistry(sqlFromPrisma(deps.db as Parameters<typeof sqlFromPrisma>[0]));
  else repo = globalRepo();
  const resolver = createAdapterResolver({ repo, keyring: () => { try { return keyringFromEnv(); } catch { return null; } } });
  const billing = deps.apis.billing as { checkBudget?: unknown } | undefined;
  let budget: BudgetPort | undefined;
  if (billing && typeof billing.checkBudget === "function") {
    const { createBudgetPort } = await import("../billing");
    budget = budgetFromBilling(createBudgetPort(billing as never) as never);
  }
  const ready = ensureSeeded(repo);
  installGateway({ repo, resolveAdapter: resolver, budget, now: () => deps.now().getTime(), logger: deps.logger ?? structuredGatewayLogger }, ready);
  await ready;
}

import { globalSingleton } from "../_shared/singleton";
const globalRepo = () => globalSingleton("ai.repo", () => new InMemoryAiRegistry());
async function ensureSeeded(repo: AiRegistryRepository) {
  if ((await repo.listProviders()).length === 0) await seedRegistry(repo); // first boot only: admins own the data afterwards
}

/** Admin console services bound to the live gateway (WS-J1 calls these after its RBAC check). */
export function getAiAdmin(golden: GoldenSource = defaultGoldenSource()) {
  return createAiAdmin({
    gateway: getGateway(), golden, // The resolver the gateway runs with (stored keys read from the database at call time). Taken from process-wide state, not a module variable:
    // the admin bundle can hold its own copy of this module, where a module variable is empty and only env keys were seen ("no API key configured").
    resolveAdapter: gatewayDeps()?.resolveAdapter ?? createEnvAdapterResolver(),
    keyring: () => { try { return keyringFromEnv(); } catch { return null; } },
  });
}

/** Native facade: registerHandler once at module load, then ai.run / ai.stream. */
export const ai = {
  run: async <O = unknown>(...a: Parameters<ReturnType<typeof getGateway>["run"]>) => { const g = getGateway(); await whenReady(); return g.run<O>(...a); },
  stream: async function* (...a: Parameters<ReturnType<typeof getGateway>["stream"]>) { const g = getGateway(); await whenReady(); yield* g.stream(...a); },
  registerHandler: registerHandler as <I, O>(taskKey: string, h: import("./gateway").TaskHandler<I, O>) => void,
  listTasks: () => getGateway().listTasks(),
};
