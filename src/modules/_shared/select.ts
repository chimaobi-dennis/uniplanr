import { globalSingleton } from "./singleton";

/**
 * Module implementation selection: MODULE_<NAME>=fake|real.
 * `MODULE_ALL=fake|real` sets every module that has no explicit MODULE_<NAME> (used by `npm run check` so the production build can prerender against fakes).
 * Default: "fake" in development/test (so nothing blocks on another workstream), "real" in production.
 * Each module's index.ts calls `selectModule` once, lazily, so env changes in tests take effect via `resetModules`.
 */
export type ModuleMode = "fake" | "real";

export function moduleMode(name: string): ModuleMode {
  const v = process.env[`MODULE_${name.toUpperCase()}`] ?? process.env.MODULE_ALL;
  if (v === "fake" || v === "real") return v;
  return process.env.NODE_ENV === "production" ? "real" : "fake";
}

export function selectModule<T>(name: string, impl: { fake: () => T; real: () => T }): () => T {
  return () => {
    const mode = moduleMode(name);
    // Cached on globalThis so every route/action/page in a Next dev server shares one instance (and its in-memory state).
    return globalSingleton(`module.${name}.${mode}`, () => (mode === "fake" ? impl.fake() : impl.real()));
  };
}

export function notImplemented(module: string): never {
  throw new Error(`Module "${module}" has no real implementation yet. Set MODULE_${module.toUpperCase()}=fake.`);
}

/** Deterministic clock for fakes/tests. */
export const FIXED_NOW = "2026-12-22T09:00:00Z";
export const now = (): string => (process.env.MODULE_FAKE_NOW ?? new Date().toISOString());
