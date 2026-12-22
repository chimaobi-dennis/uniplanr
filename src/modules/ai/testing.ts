import { FakeProvider } from "./adapters/fake";
import { createGateway, type BudgetPort, type GatewayDeps } from "./gateway";
import { InMemoryAiRegistry } from "./registry/memory";
import { listTasks } from "./tasks";
import type { ModelRecord, ProviderRecord } from "./types";

/**
 * A ready-made gateway for other modules' tests: in-memory registry, a fake provider, two fake models
 * (`fake-primary`, `fake-fallback`) routed for EVERY task. Register your task handler, script the fake, call ai.run.
 */
export async function createTestGateway(opts: { budget?: BudgetPort; deps?: Partial<GatewayDeps> } = {}) {
  const repo = new InMemoryAiRegistry();
  const fake = new FakeProvider();
  const provider: ProviderRecord = { id: "fake", kind: "fake", name: "Fake", keyEnvName: null, status: "active", retention: { zeroRetention: true, noTraining: true }, vendorAllowList: [] };
  await repo.upsertProvider(provider);
  const mk = (id: string, pin: number, pout: number): ModelRecord => ({
    id, providerId: "fake", providerModelId: id, displayName: id,
    capabilities: { tools: true, structuredOutput: true, vision: true, contextWindow: 100_000, maxOutput: 8_000 },
    priceInPerMTokMicroUsd: pin, priceOutPerMTokMicroUsd: pout, status: "active", lastHealthAt: null,
  });
  await repo.upsertModel(mk("fake-primary", 3_000_000, 15_000_000));
  await repo.upsertModel(mk("fake-fallback", 1_000_000, 5_000_000));
  for (const t of listTasks()) {
    const v = await repo.addRouteVersion({ taskKey: t.key, config: { primary: "fake-primary", fallbacks: ["fake-fallback"], params: {}, planOverrides: {} }, createdBy: "test", note: "", status: "draft" });
    await repo.activateRouteVersion(t.key, v.version);
  }
  const gateway = createGateway({
    repo, resolveAdapter: (p) => (p.kind === "fake" ? fake : null), budget: opts.budget, backoffMs: 1, ...opts.deps,
  });
  return { gateway, repo, fake };
}
