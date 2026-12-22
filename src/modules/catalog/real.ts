import type { CatalogService } from "./api";
import { globalSingleton } from "./state";

const HOLDER = "catalog.impl";
interface Holder { impl: CatalogService | null }
const holder = (): Holder => globalSingleton<Holder>(HOLDER, () => ({ impl: null }));

export function setCatalogImpl(impl: CatalogService | null): void { holder().impl = impl; }
export function currentCatalogImpl(): CatalogService | null { return holder().impl; }

/** Real mode: delegates to whatever `configureCatalog(deps)` installed (Prisma, or memory when there is no database). */
export function createCatalogReal(): CatalogService {
  return new Proxy({} as CatalogService, {
    get(_t, prop) {
      const impl = holder().impl;
      if (!impl) throw new Error("Catalog is not configured: call configureCatalog(deps) from the composition root before use (or set MODULE_CATALOG=fake).");
      return (impl as unknown as Record<string | symbol, unknown>)[prop];
    },
  });
}
