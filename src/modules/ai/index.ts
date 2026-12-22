/**
 * Public API of the AI gateway (WS-N). Other modules import ONLY from here.
 *
 *   ai.registerHandler("notify.personalize", { promptVersion: "v1", inputSchema, outputSchema, build })   // once, at module load
 *   const { output, usage, model } = await ai.run("notify.personalize", input, { userId, plan })
 *   for await (const ev of ai.stream("chat.light", input, ctx)) ...
 */
import { createEnvAdapterResolver } from "./adapters/ai-sdk";
import { createGateway, type Gateway, type GatewayDeps } from "./gateway";
import { InMemoryAiRegistry } from "./registry/memory";
import { seedRegistry } from "./seed";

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
export type { ProviderAdapter } from "./adapters/types";
export { redact } from "./privacy";
export { seedRegistry, SEED_MODELS, SEED_PROVIDERS } from "./seed";
export * from "./types";

let current: Gateway | null = null;
let ready: Promise<void> = Promise.resolve();
const registered: Array<Parameters<Gateway["registerHandler"]>> = [];

/** Wire the production gateway (Prisma repo, env resolver, billing budget port). Call once at app start. */
export function configureAi(deps: GatewayDeps): Gateway {
  current = createGateway(deps);
  for (const r of registered) current.registerHandler(...r); // handlers registered earlier survive reconfiguration
  ready = Promise.resolve();
  return current;
}

/** The process-wide gateway. Defaults to an in-memory seeded registry with env-resolved providers (no keys => no models). */
export function getAi(): Gateway {
  if (!current) {
    const repo = new InMemoryAiRegistry();
    ready = seedRegistry(repo);
    current = createGateway({ repo, resolveAdapter: createEnvAdapterResolver() });
    for (const r of registered) current.registerHandler(...r);
  }
  return current;
}

/** Facade so callers write `ai.run(...)` per the agreed signature. */
export const ai = {
  run: async <O = unknown>(...a: Parameters<Gateway["run"]>) => { const g = getAi(); await ready; return g.run<O>(...a); },
  stream: async function* (...a: Parameters<Gateway["stream"]>) { const g = getAi(); await ready; yield* g.stream(...a); },
  registerHandler: (...a: Parameters<Gateway["registerHandler"]>) => { registered.push(a); getAi().registerHandler(...a); },
  listTasks: () => getAi().listTasks(),
};

// --- Integration (WS-Z): ws-0 skeleton surface kept alongside the real gateway. ---
// `getAi()` above is the real Gateway (its run/stream/listTasks are call-compatible with ws-0's AiApi).
// The contract-level fake stays available for other modules' tests.
export type { AiApi, AiRunResult, AiStreamEvent } from "./api";
export { createAiFake } from "./fake";
export { fixtureTasks } from "./fixtures";
