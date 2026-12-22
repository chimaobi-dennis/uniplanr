import { ai } from "@/modules/ai";
import type { ModuleDeps } from "@/server/ports";
import { makeAiRun, type RunBudgetState } from "./ai-adapter";
import { registerIngestionHandlers } from "./prompts";
import { setIngestionService } from "./real";
import { createIngestionService, type CatalogPort, type IngestionService } from "./service";
import { InMemoryStore, PrismaStore, type PrismaLike } from "./store";

export const DEFAULT_RUN_CAP_MICRO_USD = 5_000_000; // $5 per run unless the caller passes one

/**
 * Composition-root entry (WS-R wiring contract). Picks the Prisma store when `deps.db` is present,
 * registers the ingest.* AI handlers, and publishes only through the catalog port.
 */
export function configureIngestion(deps: ModuleDeps): IngestionService {
  registerIngestionHandlers((task, handler) => ai.registerHandler(task as never, handler as never));
  const budget: RunBudgetState = { capMicroUsd: DEFAULT_RUN_CAP_MICRO_USD, spentMicroUsd: 0 };
  const service = createIngestionService({
    now: deps.now,
    store: deps.db ? new PrismaStore(deps.db as PrismaLike) : new InMemoryStore(),
    catalog: deps.apis.catalog as unknown as CatalogPort,
    aiRun: makeAiRun(deps.aiRun, budget),
  });
  setIngestionService(service);
  return service;
}
