import type { ModuleDeps } from "@/server/ports";
import { selectModule } from "../_shared/select";
import type { CatalogService } from "./api";
import { fromEventBus } from "./events";
import { createCatalogFake } from "./fake";
import { createCatalogMemory, seedState, sharedMemoryState } from "./memory";
import { createContentPrisma, setContentStore } from "./content-store";
import { createCatalogPrisma } from "./prisma";
import { createCatalogReal, setCatalogImpl } from "./real";

export type { CatalogApi, CatalogService, CountryRecord, EditionScholarship, PortalUrls } from "./api";
export type { CatalogAdminApi, CodeHistoryRow, EditionSubmission, PortalTemplates } from "./admin-api";
export { createCatalogFake } from "./fake";
export { createCatalogMemory, seedState } from "./memory";
export { createCatalogPrisma } from "./prisma";
export { createContentMemory, createContentPrisma, getContentStore, resetContentMemory, setContentStore } from "./content-store";
export type { BlogPost, CatalogContentStore, DocumentTypeRow, UniFile, WritingTemplateRow } from "./content-store";
export { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "./fixtures";

/** Public reads + admin writes. Fake mode: process-wide in-memory state seeded from fixtures. Real mode: whatever `configureCatalog` installed. */
export const getCatalog: () => CatalogService = selectModule<CatalogService>("catalog", {
  fake: () => createCatalogMemory({ state: sharedMemoryState() }),
  real: createCatalogReal,
});
/** Same object as `getCatalog()`; named for call sites that only use the admin half. */
export const getCatalogAdmin = getCatalog;

/**
 * Composition-root hook (WS-R). Prisma when `deps.db` is set, otherwise the shared in-memory catalogue.
 * Publishing and edition changes are announced on `deps.events` (edition.published / edition.changed).
 */
export function configureCatalog(deps: ModuleDeps): void {
  const events = fromEventBus(deps.events as never);
  const impl = deps.db
    ? createCatalogPrisma(deps.db as Parameters<typeof createCatalogPrisma>[0], { events, now: deps.now })
    : createCatalogMemory({ state: sharedMemoryState(), events, now: deps.now });
  setCatalogImpl(impl);
  setContentStore(deps.db ? createContentPrisma(deps.db as Parameters<typeof createContentPrisma>[0]) : null);
}

/** Test seam: install any implementation (e.g. Prisma on PGlite) as the real catalogue. */
export { setCatalogImpl };

/** Test seam: re-seed the shared in-memory catalogue from the fixtures, in place (existing handles see the reset). */
export function resetCatalogMemory(): void { Object.assign(sharedMemoryState(), seedState()); }

/** Test seam: direct access to the shared in-memory state (to arrange fixtures the public API refuses to create, e.g. a published edition reopened). */
export { sharedMemoryState as catalogMemoryState };
