import { selectModule } from "../_shared/select";
import { createCatalogFake } from "./fake";
import { createCatalogReal } from "./real";
export type { CatalogApi, EditionScholarship, PortalUrls } from "./api";
export { createCatalogFake } from "./fake";
export { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "./fixtures";
export const getCatalog = selectModule("catalog", { fake: () => createCatalogFake(), real: createCatalogReal });
