import { selectModule } from "../_shared/select";
import { createAiFake } from "./fake";
import { createAiReal } from "./real";
export type { AiApi, AiRunResult, AiStreamEvent } from "./api";
export { createAiFake } from "./fake";
export { fixtureTasks } from "./fixtures";
/** Resolve the active implementation (MODULE_AI=fake|real). */
export const getAi = selectModule("ai", { fake: () => createAiFake(), real: createAiReal });
