import { selectModule } from "../_shared/select";
import { createMatchingFake } from "./fake";
import { createMatchingReal } from "./real";
export type { MatchingApi } from "./api";
export { createMatchingFake } from "./fake";

export const getMatching = selectModule("matching", { fake: () => createMatchingFake(), real: createMatchingReal });
