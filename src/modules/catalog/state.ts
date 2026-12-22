/** Process-wide singleton that survives Next.js module re-evaluation (dev HMR, per-route bundles). */
export function globalSingleton<T>(key: string, init: () => T): T {
  const g = globalThis as unknown as Record<string, unknown>;
  const k = `__uniplanr_${key}`;
  return (g[k] ??= init()) as T;
}
export function resetGlobalSingleton(key: string): void {
  delete (globalThis as unknown as Record<string, unknown>)[`__uniplanr_${key}`];
}
