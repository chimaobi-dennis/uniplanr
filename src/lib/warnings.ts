import { logger } from "./log/logger";
/**
 * Start-up warnings for optional secrets that are missing (names only, never values). A module that can run in a reduced
 * mode (for example documents with in-memory file storage) records it here instead of failing the start; /api/health
 * reports them and marks the app degraded until the secret is set. Shared per process via globalThis.
 */
const KEY = Symbol.for("uniplanr.startupWarnings");
const store = (): Set<string> => ((globalThis as Record<symbol, unknown>)[KEY] ??= new Set<string>()) as Set<string>;

export function warnStartup(message: string): void {
  if (!store().has(message)) logger.warn("startup.warning", { message });
  store().add(message);
}
export const startupWarnings = (): string[] => [...store()];
export function clearStartupWarnings(): void { store().clear(); }
