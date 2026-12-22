import { selectModule } from "../_shared/select";
import { createMatchingFake } from "./fake";
import { createMatchingConfigured, createMatchingReal } from "./real";
export type { MatchingApi } from "./api";
export type { MatchingDeps, ScholarshipDataSource } from "./real";
export type { ExplainFn, ExplainFacts } from "./types";
export { createMatchingFake } from "./fake";
export { configureMatching, createMatchingConfigured, createMatchingReal } from "./real";
export { TABLES_VERSION, ENGINE_VERSION } from "./data/version";

export const getMatching = selectModule("matching", { fake: () => createMatchingFake(), real: createMatchingConfigured });
export { MATCH_EXPLAIN_TASK, ExplainFactsSchema } from "./explain-task";
