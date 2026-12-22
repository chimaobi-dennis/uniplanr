/**
 * Process-wide singleton storage. Next dev/Turbopack can load a module more than once (route handlers vs
 * server actions vs pages), so module-level variables holding in-memory state diverge. Anything stateful in
 * a fake or in-memory "real" repo must live here:
 *
 *   const store = globalSingleton("billing.slots", () => new Map<string, Set<string>>());
 */
const KEY = Symbol.for("uniplanr.singletons");
type Registry = Map<string, unknown>;

function registry(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  return (g[KEY] ??= new Map());
}

export function globalSingleton<T>(name: string, create: () => T): T {
  const r = registry();
  if (!r.has(name)) r.set(name, create());
  return r.get(name) as T;
}

/** Test helper: drop every singleton (fresh state between tests). */
export function resetSingletons(): void {
  registry().clear();
}
