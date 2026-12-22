import type { ModuleDeps } from "../../server/ports";
import { sqlFromPrisma } from "./sql";
import { createGuidesReal, type GuidesRealApi } from "./real";

type G = typeof globalThis & { __uniplanr_guides?: GuidesRealApi };
const g = globalThis as G;

/** Module state lives on globalThis so Next's per-route bundles share one instance (and HMR keeps it). */
export function getConfiguredGuides(): GuidesRealApi {
  if (!g.__uniplanr_guides) throw new Error("Guides module is not configured: the composition root must call configureGuides(deps) first.");
  return g.__uniplanr_guides;
}
export function setConfiguredGuides(api: GuidesRealApi | undefined) { g.__uniplanr_guides = api; }

/** Called by the composition root. Uses Prisma-backed repositories when `deps.db` is set, in-memory otherwise. */
export function configureGuides(deps: ModuleDeps, opts: { portalMaxProgrammes?: number; autoSeed?: boolean } = {}): void {
  g.__uniplanr_guides = createGuidesReal({
    sql: deps.db ? sqlFromPrisma(deps.db) : undefined,
    catalog: { getEdition: (id) => deps.apis.catalog.getEdition(id), getScholarshipEdition: (id) => deps.apis.catalog.getScholarshipEdition(id) },
    billing: { getEntitlements: (u) => deps.apis.billing.getEntitlements(u) },
    now: deps.now, ...opts,
  });
}
