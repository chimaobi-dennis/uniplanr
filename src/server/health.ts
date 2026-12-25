import { MODULE_NAMES, STATELESS_MODULES, productionWarnings, type ModuleModes } from "./config";
import type { Container } from "./container";
import type { DbPing } from "./db";
import { startupWarnings } from "@/lib/warnings";

export interface HealthReport {
  status: "ok" | "degraded" | "down";
  appEnv: string;
  commit?: string;
  modules: ModuleModes;
  db: { mode: "prisma" | "memory"; schema: string } & Partial<DbPing>;
  wiring: { wired: number; skipped: number; unavailable: number; failed: number; failedSteps: string[] };
  memoryBacked: string[];
  /** What would stop a production start (informational outside production). */
  productionBlockers: string[];
  /** Optional secrets that are missing: the app runs reduced (names only). */
  warnings: string[];
}

/** No secrets: module modes, counts, step names. Problem texts name env vars, never their values. */
export async function buildHealth(c: Container, env: Record<string, string | undefined> = process.env): Promise<HealthReport> {
  const ping = c.db.mode === "prisma" ? await c.db.ping() : undefined;
  const counts = { wired: 0, skipped: 0, unavailable: 0, failed: 0 };
  for (const s of c.wiring) counts[s.status]++;
  const problems = c.problems();
  const dbDown = c.db.mode === "prisma" && (!ping?.reachable || !ping.schemaPresent);
  const prod = c.appEnv === "production";
  const warnings = [...new Set([...startupWarnings(), ...(c.appEnv === "production" || c.appEnv === "staging" ? productionWarnings({ env, modes: c.modes }) : [])])];
  const status: HealthReport["status"] = dbDown || counts.failed > 0 || (prod && problems.length > 0) ? "down" : c.memoryBacked.some((m) => !STATELESS_MODULES.includes(m)) || warnings.length > 0 ? "degraded" : "ok";
  return {
    status, appEnv: c.appEnv, commit: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7),
    modules: Object.fromEntries(MODULE_NAMES.map((n) => [n, c.modes[n]])) as ModuleModes,
    db: { mode: c.db.mode, schema: c.db.schema, ...ping },
    wiring: { ...counts, failedSteps: c.wiring.filter((s) => s.status === "failed").map((s) => s.step) },
    memoryBacked: [...c.memoryBacked], productionBlockers: problems, warnings,
  };
}

/** What an unauthenticated caller may see: the status word and nothing else (no versions, module modes, schema, env names or timings). */
export function publicHealth(r: Pick<HealthReport, "status">): { status: HealthReport["status"] } {
  return { status: r.status };
}
