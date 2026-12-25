/** Wires state, audit writer, guard and services. One instance per process (survives dev HMR via globalThis). */
import { getAccounts } from "@/modules/accounts";
import { moduleMode } from "../_shared/select";
import { createAuditWriter, type AuditWriter } from "./audit";
import { configureGuard, setGuardBootstrap, type AdminSession, type GuardDeps } from "./guard";
import type { ResourceFacts } from "./can";
import { createState, type AdminState } from "./store";
import type { ExternalPorts } from "./ports";
import { createUserService } from "./services/users";
import { createAdvisorService } from "./services/advisors";
import { createBillingAdminService } from "./services/billing";
import { createAiConsoleService, createCommsService, createSystemService } from "./services/comms";
import { createDashboardService } from "./services/dashboard";
import { createCatalogLists, type CatalogLists } from "./services/catalog-lists";
import { getCatalog } from "@/modules/catalog";

export interface AdminRuntime {
  state: AdminState; audit: AuditWriter; facts: ResourceFacts; guardDeps: GuardDeps;
  /** Real-module ports found by configureAdmin(); empty in fake mode (services then use the in-memory state). */
  ext: ExternalPorts;
  /** Swap in the persistent audit writer / real session source / ports. Re-wires the guard. */
  use(patch: { audit?: AuditWriter; getSession?: () => Promise<AdminSession | null>; ext?: ExternalPorts }): void;
  users: AsyncService<ReturnType<typeof createUserService>>;
  advisors: ReturnType<typeof createAdvisorService>;
  billing: ReturnType<typeof createBillingAdminService>;
  comms: ReturnType<typeof createCommsService>;
  system: ReturnType<typeof createSystemService>;
  ai: ReturnType<typeof createAiConsoleService>;
  dashboard: ReturnType<typeof createDashboardService>;
  /** Paginated catalogue lists for the admin screens (in memory here; SQL when a database is configured). */
  catalogLists: CatalogLists;
}

/** The users service is async: in memory it answers at once, on the database every call is a query. */
type AsyncService<S> = { [K in keyof S]: S[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : S[K] };
function asAsync<S extends object>(s: S): AsyncService<S> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) out[k] = typeof v === "function" ? async (...a: unknown[]) => (v as (...x: unknown[]) => unknown).apply(s, a) : v;
  return out as AsyncService<S>;
}

async function requestInfo() {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? undefined, userAgent: h.get("user-agent") ?? undefined };
  } catch { return {}; }
}

/** Dev/test only: ADMIN_DEV_ROLE=owner|admin|support|advisor|... signs you in as a seeded staff user while accounts is a fake. Never active in production. */
function devSession(state: AdminState): AdminSession | null {
  const role = process.env.ADMIN_DEV_ROLE;
  if (!role || process.env.NODE_ENV === "production" || moduleMode("accounts") !== "fake") return null;
  const staff = [...state.staff.values()].find((u) => u.roles.includes(role as never));
  return staff ? { id: "dev_session", userId: staff.id, anonymousId: null, roles: staff.roles, twoFactorVerified: true, expiresAt: "2099-01-01T00:00:00Z" } : null;
}

export function createAdminRuntime(opts: { users?: number; getSession?: () => Promise<AdminSession | null> } = {}): AdminRuntime {
  const state = createState(opts.users);
  let audit = createAuditWriter();
  let getSession = opts.getSession ?? (async () => devSession(state) ?? (await getAccounts().getSession()));
  const ext: ExternalPorts = {};
  const facts: ResourceFacts = {
    isAssigned: (advisorId, studentId) => state.assignments.some((a) => a.advisorId === advisorId && a.studentId === studentId),
    rolesOf: (id) => (state.users.get(id) ?? state.staff.get(id))?.roles ?? [],
  };
  const guardDeps: GuardDeps = { getSession: () => getSession(), getRequestInfo: requestInfo, facts, get audit() { return audit; }, now: () => new Date() };
  configureGuard(guardDeps);
  const rt: AdminRuntime = {
    state, get audit() { return audit; }, facts, guardDeps, ext,
    use(patch) {
      if (patch.audit) audit = patch.audit;
      if (patch.getSession) getSession = patch.getSession;
      if (patch.ext) Object.assign(ext, patch.ext);
      configureGuard(guardDeps);
    },
    users: asAsync(createUserService(state, () => ext)), advisors: createAdvisorService(state), billing: createBillingAdminService(state, () => ext),
    comms: createCommsService(state), system: createSystemService(state), ai: createAiConsoleService(state), dashboard: createDashboardService(state),
    catalogLists: createCatalogLists(() => getCatalog()),
  };
  return rt;
}

const g = globalThis as unknown as { __adminRuntime?: AdminRuntime };
export function getAdminRuntime(): AdminRuntime { return (g.__adminRuntime ??= createAdminRuntime()); }
export function resetAdminRuntime(rt?: AdminRuntime) { g.__adminRuntime = rt; }
setGuardBootstrap(() => configureGuard(getAdminRuntime().guardDeps));
