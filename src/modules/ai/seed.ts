/**
 * Seed data: the ONLY place provider model ids appear in code. Prices are PLACEHOLDERS to be confirmed by the owner
 * in the admin console against each provider's pricing page before production (micro-USD per million tokens).
 */
import { listTasks } from "./tasks";
import type { AiRegistryRepository } from "./registry/repository";
import type { ModelRecord, ProviderRecord, RouteConfig } from "./types";

const retention = { zeroRetention: true, noTraining: true };

export const SEED_PROVIDERS: ProviderRecord[] = [
  { id: "anthropic", kind: "anthropic", name: "Anthropic", keyEnvName: "ANTHROPIC_API_KEY", status: "active", retention, vendorAllowList: [] },
  { id: "openrouter", kind: "openrouter", name: "OpenRouter", keyEnvName: "OPENROUTER_API_KEY", status: "active", retention, vendorAllowList: ["anthropic"] },
];

const caps = (contextWindow: number, maxOutput: number, vision = true) => ({ tools: true, structuredOutput: true, vision, contextWindow, maxOutput });
const m = (id: string, providerModelId: string, displayName: string, pin: number, pout: number, status: ModelRecord["status"] = "active"): ModelRecord => ({
  id, providerId: "anthropic", providerModelId, displayName, capabilities: caps(200_000, 16_000),
  priceInPerMTokMicroUsd: pin, priceOutPerMTokMicroUsd: pout, status, lastHealthAt: null,
});

export const SEED_MODELS: ModelRecord[] = [
  m("claude-haiku", "claude-haiku-5-5", "Claude Haiku 5.5", 1_000_000, 5_000_000),
  m("claude-sonnet", "claude-sonnet-5-5", "Claude Sonnet 5.5", 3_000_000, 15_000_000),
  m("claude-opus", "claude-opus-5-5", "Claude Opus 5.5", 5_000_000, 25_000_000),
];

/** Initial task -> model proposal (owner approves in the admin console). cheap = haiku, standard = sonnet, hard = opus. */
const STRONG = new Set(["chat.main", "ingest.escalate", "doc.draft", "doc.revise", "steps.generate"]);
const CHEAP = new Set(["classify", "chat.light", "notify.personalize", "ingest.match", "ingest.summarize_diff", "ingest.extract", "eval.judge", "plan.personalize"]);

export function seedRouteFor(taskKey: string): RouteConfig {
  const [primary, fb] = STRONG.has(taskKey) ? ["claude-sonnet", "claude-opus"] : CHEAP.has(taskKey) ? ["claude-haiku", "claude-sonnet"] : ["claude-sonnet", "claude-haiku"];
  return { primary: primary!, fallbacks: [fb!], params: {}, planOverrides: taskKey === "chat.main" ? { premium: { primary: "claude-opus", fallbacks: ["claude-sonnet"] } } : {} };
}

export async function seedRegistry(repo: AiRegistryRepository, actor = "seed") {
  for (const p of SEED_PROVIDERS) await repo.upsertProvider(p);
  for (const x of SEED_MODELS) await repo.upsertModel(x);
  for (const t of listTasks()) {
    const v = await repo.addRouteVersion({ taskKey: t.key, config: seedRouteFor(t.key), createdBy: actor, note: "seed", status: "draft" });
    await repo.activateRouteVersion(t.key, v.version);
  }
}
