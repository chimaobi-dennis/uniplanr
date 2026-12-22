/** The slice of the composition root's EventBus the catalogue needs (kept structural so tests can pass a spy). */
export interface CatalogEvents {
  emitPublished(editionId: string, programSlug: string | undefined, actorId: string): Promise<void>;
  emitChanged(editionId: string, programSlug: string | undefined, actorId: string): Promise<void>;
  emitScholarshipExpired(scholarshipEditionId: string): Promise<void>;
}
export function fromEventBus(bus: { emit(name: never, payload: never): Promise<void> } | undefined): CatalogEvents | undefined {
  if (!bus) return undefined;
  const emit = bus.emit as unknown as (name: string, payload: unknown) => Promise<void>;
  return {
    emitPublished: (editionId, programSlug, actorId) => emit.call(bus, "edition.published", { editionId, programSlug, actorId }),
    emitChanged: (editionId, programSlug, actorId) => emit.call(bus, "edition.changed", { editionId, programSlug, actorId }),
    emitScholarshipExpired: (scholarshipEditionId) => emit.call(bus, "scholarship.expired", { scholarshipEditionId }),
  };
}
