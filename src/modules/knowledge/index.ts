import { selectModule } from "../_shared/select";
import { createKnowledgeFake } from "./fake";
import { createKnowledgeReal } from "./real";
export type { KnowledgeApi } from "./api";
export { createKnowledgeFake } from "./fake";
export { fixtureKnowledge } from "./fixtures";
export const getKnowledge = selectModule("knowledge", { fake: () => createKnowledgeFake(), real: createKnowledgeReal });
