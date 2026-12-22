import { selectModule } from "../_shared/select";
import { createGuidesFake } from "./fake";
import { createGuidesReal } from "./real";
export type { GuidesApi } from "./api";
export { createGuidesFake } from "./fake";
export { fixtureTemplates, fixtureTracks } from "./fixtures";
export const getGuides = selectModule("guides", { fake: () => createGuidesFake(), real: createGuidesReal });
