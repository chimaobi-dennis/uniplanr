import { selectModule } from "../_shared/select";
import { createIngestionFake } from "./fake";
import { createIngestionReal } from "./real";
export type { IngestionApi } from "./api";
export { createIngestionFake } from "./fake";

export const getIngestion = selectModule("ingestion", { fake: () => createIngestionFake(), real: createIngestionReal });
export * as pipeline from "./pipeline";
export { createIngestionService, IngestionError, type IngestionService } from "./service";
