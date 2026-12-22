import { getTask, missingCapabilities } from "../tasks";
import type { ModelRecord, ModelChain, RouteConfig } from "../types";

export interface RouteIssue {
  modelId: string;
  problem: "unknown_model" | "missing_capability" | "disabled_model";
  detail: string;
}

function chainModelIds(c: ModelChain): string[] {
  return [c.primary, ...c.fallbacks];
}

/** Every model referenced by a route config, including plan overrides and canary. */
export function referencedModelIds(config: RouteConfig): string[] {
  const ids = [...chainModelIds(config)];
  for (const o of Object.values(config.planOverrides)) if (o) ids.push(...chainModelIds(o));
  if (config.canary) ids.push(config.canary.modelId);
  return [...new Set(ids)];
}

/** Reject routes whose models do not exist or lack the task's required capabilities. Disabled models are reported too. */
export function validateRouteConfig(taskKey: string, config: RouteConfig, models: ModelRecord[]): RouteIssue[] {
  const task = getTask(taskKey);
  if (!task) return [{ modelId: "", problem: "unknown_model", detail: `unknown task ${taskKey}` }];
  const byId = new Map(models.map((m) => [m.id, m]));
  const issues: RouteIssue[] = [];
  for (const id of referencedModelIds(config)) {
    const m = byId.get(id);
    if (!m) { issues.push({ modelId: id, problem: "unknown_model", detail: "model not in registry" }); continue; }
    const miss = missingCapabilities(task, m.capabilities);
    if (miss.length) issues.push({ modelId: id, problem: "missing_capability", detail: `lacks ${miss.join(", ")}` });
    if (m.status === "disabled") issues.push({ modelId: id, problem: "disabled_model", detail: "model is disabled" });
  }
  return issues;
}
