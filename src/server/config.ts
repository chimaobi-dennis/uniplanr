/**
 * Composition-time configuration, read straight from an env record (never from `@/env`, which throws
 * when secrets are missing). Pure: pass a record in tests. No values are ever logged or returned.
 */
export const MODULE_NAMES = [
  "accounts", "catalog", "ingestion", "matching", "guides", "chat",
  "documents", "notifications", "billing", "knowledge", "admin", "ai",
] as const;
export type ModuleName = (typeof MODULE_NAMES)[number];
export type ModuleMode = "fake" | "real";
export type ModuleModes = Record<ModuleName, ModuleMode>;
export type EnvRecord = Record<string, string | undefined>;

export type AppEnvName = "production" | "staging" | "development" | "test";

/** `APP_ENV` wins; otherwise NODE_ENV decides. Staging deployments set APP_ENV=staging so they may run fakes. */
export function appEnv(env: EnvRecord = process.env): AppEnvName {
  const a = env.APP_ENV;
  if (a === "production" || a === "staging" || a === "development" || a === "test") return a;
  if (env.NODE_ENV === "production") return "production";
  if (env.NODE_ENV === "test") return "test";
  return "development";
}

/** Same rule as `src/modules/_shared/select.ts`: MODULE_<NAME> > MODULE_ALL > (production ? real : fake). */
export function resolveModes(env: EnvRecord = process.env): ModuleModes {
  const out = {} as ModuleModes;
  for (const name of MODULE_NAMES) {
    const v = env[`MODULE_${name.toUpperCase()}`] ?? env.MODULE_ALL;
    out[name] = v === "fake" || v === "real" ? v : env.NODE_ENV === "production" ? "real" : "fake";
  }
  return out;
}

/** `next build` and CI prerender against fakes with no secrets; the production guard must not fire then. */
export function isBuildPhase(env: EnvRecord = process.env): boolean {
  return env.NEXT_PHASE === "phase-production-build" || env.SKIP_ENV_VALIDATION === "1" || env.SKIP_ENV_VALIDATION === "true";
}

export class CompositionError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Refusing to start in production:\n - ${problems.join("\n - ")}`);
    this.name = "CompositionError";
    this.problems = problems;
  }
}

export interface ProductionCheckInput {
  env?: EnvRecord;
  modes?: ModuleModes;
  /** Module names whose real implementation still runs on in-memory storage. */
  memoryBacked?: readonly string[];
}

/** Real modules that hold no state: running without a repository is correct for them, not a data-loss risk. */
export const STATELESS_MODULES: readonly string[] = ["matching"];

/** Everything that must be true before the app serves real users. Returns problems; empty = ready. */
export function productionProblems(input: ProductionCheckInput = {}): string[] {
  const env = input.env ?? process.env;
  const modes = input.modes ?? resolveModes(env);
  const problems: string[] = [];
  for (const name of MODULE_NAMES) {
    if (modes[name] === "fake") problems.push(`module "${name}" is fake (MODULE_${name.toUpperCase()}=fake or MODULE_ALL=fake)`);
  }
  if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set");
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) problems.push("AUTH_SECRET is missing or shorter than 32 characters");
  if (env.E2E_AUTH === "true" || env.E2E_AUTH === "1") problems.push("E2E_AUTH must not be enabled");
  if (env.MODULE_FAKE_NOW) problems.push("MODULE_FAKE_NOW must not be set");
  if ((modes.billing === "real" || modes.admin === "real") && !env.CRYPTO_MASTER_KEY) problems.push("CRYPTO_MASTER_KEY is not set (provider keys and the portal vault need it)");
  if (!env.APP_URL && !env.NEXT_PUBLIC_APP_URL) problems.push("APP_URL / NEXT_PUBLIC_APP_URL is not set (links in emails and metadata need it)");
  for (const m of (input.memoryBacked ?? []).filter((x) => !STATELESS_MODULES.includes(x))) problems.push(`module "${m}" has no persistent repository: it would lose data on every deploy`);
  return problems;
}

/**
 * Decision D8: secrets the owner enters after deploy (AI keys in the admin console, mail, background jobs, file storage) are
 * warnings, never start blockers. Names only, no values. /api/health lists them and reports "degraded".
 */
export function productionWarnings(input: ProductionCheckInput = {}): string[] {
  const env = input.env ?? process.env;
  const modes = input.modes ?? resolveModes(env);
  const w: string[] = [];
  if (modes.ai === "real" && !env.ANTHROPIC_API_KEY && !env.OPENROUTER_API_KEY) w.push("ai: no provider key in the environment; add one in the admin AI console (needs CRYPTO_MASTER_KEY) or AI features answer \"not configured\"");
  if (modes.notifications === "real" && !env.BREVO_API_KEY) w.push("notifications: BREVO_API_KEY is not set; emails use the fake mailer and are not delivered");
  if (!env.INNGEST_SIGNING_KEY || !env.INNGEST_EVENT_KEY) w.push("jobs: INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY are not set; background jobs do not run");
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) w.push("documents: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set; file storage is in memory");
  if (!env.TURNSTILE_SECRET_KEY) w.push("auth: TURNSTILE_SECRET_KEY is not set; bot checks are off");
  return w;
}

/** Throws CompositionError in production (outside the build phase). Other environments only get warnings from health. */
export function assertProductionReady(input: ProductionCheckInput = {}): void {
  const env = input.env ?? process.env;
  if (appEnv(env) !== "production" || isBuildPhase(env)) return;
  const problems = productionProblems({ ...input, env });
  if (problems.length) throw new CompositionError(problems);
}
