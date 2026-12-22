import { globalSingleton } from "../_shared/singleton";
import { createEnvAdapterResolver } from "./adapters/ai-sdk";
import { createGateway, type Gateway, type GatewayDeps, type TaskHandler } from "./gateway";
import { InMemoryAiRegistry } from "./registry/memory";
import { seedRegistry } from "./seed";

/** Process-wide module state (globalSingleton: Next can load this module more than once). */
interface State {
  gateway: Gateway | null;
  ready: Promise<void>;
  handlers: Array<[string, TaskHandler]>;
  deps: GatewayDeps | null;
}
const state = () => globalSingleton<State>("ai.state", () => ({ gateway: null, ready: Promise.resolve(), handlers: [], deps: null }));

export function installGateway(deps: GatewayDeps, ready: Promise<void> = Promise.resolve()): Gateway {
  const s = state();
  s.deps = deps;
  s.gateway = createGateway(deps);
  s.ready = ready;
  for (const [k, h] of s.handlers) s.gateway.registerHandler(k, h); // handlers registered earlier survive reconfiguration
  return s.gateway;
}

/** The gateway. Before configureAi() runs: an in-memory seeded registry with env-resolved providers (no keys => no models). */
export function getGateway(): Gateway {
  const s = state();
  if (!s.gateway) {
    const repo = new InMemoryAiRegistry();
    installGateway({ repo, resolveAdapter: createEnvAdapterResolver() }, seedRegistry(repo));
  }
  return s.gateway!;
}

/** The deps the live gateway was built with (registry, credential resolver). Process-wide, so every bundle copy of this module sees the same ones. */
export const gatewayDeps = (): GatewayDeps | null => state().deps;

export const whenReady = () => state().ready;

export function registerHandler(taskKey: string, handler: TaskHandler) {
  const s = state();
  s.handlers = [...s.handlers.filter(([k]) => k !== taskKey), [taskKey, handler]];
  getGateway().registerHandler(taskKey, handler);
}
