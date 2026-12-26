import { selectModule } from "../_shared/select";
import { createIngestionFake } from "./fake";
import { createIngestionReal } from "./real";
export type { IngestionApi } from "./api";
export { createIngestionFake } from "./fake";

export const getIngestion = selectModule("ingestion", { fake: () => createIngestionFake(), real: createIngestionReal });
export * as pipeline from "./pipeline";
export { createIngestionService, IngestionError, type IngestionService } from "./service";
export { configureIngestion } from "./configure";
export { registerIngestionHandlers } from "./prompts";
export { setIngestionService } from "./real";
export { makeAiRun } from "./ai-adapter";
export { InMemoryStore, PrismaStore } from "./store";
export type { CatalogPort, ServiceDeps } from "./service";
