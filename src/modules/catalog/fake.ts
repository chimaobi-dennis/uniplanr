import type { ProgramEdition } from "@/contracts";
import type { CatalogService } from "./api";
import { fixtureEditions } from "./fixtures";
import { createCatalogMemory, seedState } from "./memory";

/** A fresh, isolated in-memory catalogue seeded from the fixtures (used by other modules' fakes and by tests). */
export function createCatalogFake(seed: ProgramEdition[] = fixtureEditions): CatalogService {
  return createCatalogMemory({ state: seedState({ editions: seed }) });
}
