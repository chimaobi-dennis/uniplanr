import type { IngestionApi } from "./api";
import { createIngestionService, type IngestionService } from "./service";

let current: IngestionService | null = null;

export function setIngestionService(s: IngestionService): void { current = s; }
export function getIngestionService(): IngestionService {
  return (current ??= createIngestionService());
}

/** Real mode: the configured service (Prisma store when the composition root supplied a db), else in-memory. */
export function createIngestionReal(): IngestionApi { return getIngestionService(); }
