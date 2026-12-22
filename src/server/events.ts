/**
 * Tiny typed in-process event bus. Domain events that other parts of the app react to
 * (e.g. `edition.published` -> revalidate the catalogue cache) go through here so modules stay decoupled.
 * Handlers must be idempotent; a failing handler never breaks the publisher (errors go to `onError`).
 */
export interface DomainEvents {
  "edition.published": { editionId: string; programSlug?: string; actorId?: string };
  "edition.changed": { editionId: string; programSlug?: string; actorId?: string };
  "scholarship.expired": { scholarshipEditionId: string };
}
export type EventName = keyof DomainEvents;
type Handler<K extends EventName> = (payload: DomainEvents[K]) => void | Promise<void>;

export interface EventBus {
  on<K extends EventName>(name: K, h: Handler<K>): () => void;
  emit<K extends EventName>(name: K, payload: DomainEvents[K]): Promise<void>;
}

export function createEventBus(onError: (name: EventName, err: unknown) => void = () => undefined): EventBus {
  const handlers = new Map<EventName, Set<Handler<EventName>>>();
  return {
    on(name, h) {
      const set = handlers.get(name) ?? new Set();
      set.add(h as Handler<EventName>);
      handlers.set(name, set);
      return () => set.delete(h as Handler<EventName>);
    },
    async emit(name, payload) {
      for (const h of [...(handlers.get(name) ?? [])]) {
        try { await h(payload as never); } catch (e) { onError(name, e); }
      }
    },
  };
}
