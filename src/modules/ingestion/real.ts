import type { IngestionApi } from "./api";
import { createIngestionService, type IngestionService } from "./service";

import { globalSingleton } from "../_shared/singleton";

// Process-wide, not a module variable: the admin bundle can hold its own copy of this module and would otherwise miss the configured (database-backed) service.
const holder = () => globalSingleton<{ current: IngestionService | null }>("ingestion.service", () => ({ current: null }));

export function setIngestionService(s: IngestionService): void { holder().current = s; }
export function getIngestionService(): IngestionService {
  const h = holder();
  return (h.current ??= createIngestionService());
}

/** Real mode: the configured service (Prisma store when the composition root supplied a db), else in-memory. */
export function createIngestionReal(): IngestionApi { return getIngestionService(); }
