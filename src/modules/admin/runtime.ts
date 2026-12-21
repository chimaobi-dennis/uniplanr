/** Wires state, audit writer, guard and services. One instance per process (survives dev HMR via globalThis). */
import { getAccounts } from "@/modules/accounts";
import { moduleMode } from "../_shared/select";
import { createAuditWriter, type AuditWriter } from "./audit";
import { configureGuard, setGuardBootstrap, type AdminSession, type GuardDeps } from "./guard";
import type { ResourceFacts } from "./can";
import { createState, type AdminState } from "./store";
import { createUserService } from "./services/users";
import { createAdvisorService } from "./services/advisors";
import { createBillingAdminService } from "./services/billing";
import { createAiConsoleService, createCommsService, createSystemService } from "./services/comms";
import { createDashboardService } from "./services/dashboard";

export interface AdminRuntime {
  state: AdminState; audit: AuditWriter; facts: ResourceFacts; guardDeps: GuardDeps;
  users: ReturnType<typeof createUserService>;
  advisors: ReturnType<typeof createAdvisorService>;
  billing: ReturnType<typeof createBillingAdminService>;
  comms: ReturnType<typeof createCommsService>;
  system: ReturnType<typeof createSystemService>;
  ai: ReturnType<typeof createAiConsoleService>;
  dashboard: ReturnType<typeof createDashboardService>;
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
  const audit = createAuditWriter();
  const facts: ResourceFacts = {
    isAssigned: (advisorId, studentId) => state.assignments.some((a) => a.advisorId === advisorId && a.studentId === studentId),
    rolesOf: (id) => (state.users.get(id) ?? state.staff.get(id))?.roles ?? [],
  };
  const guardDeps: GuardDeps = { getSession: opts.getSession ?? (async () => devSession(state) ?? (await getAccounts().getSession())), getRequestInfo: requestInfo, facts, audit, now: () => new Date() };
  configureGuard(guardDeps);
  return {
    state, audit, facts, guardDeps, users: createUserService(state), advisors: createAdvisorService(state), billing: createBillingAdminService(state),
    comms: createCommsService(state), system: createSystemService(state), ai: createAiConsoleService(state), dashboard: createDashboardService(state),
  };
}

const g = globalThis as unknown as { __adminRuntime?: AdminRuntime };
export function getAdminRuntime(): AdminRuntime { return (g.__adminRuntime ??= createAdminRuntime()); }
export function resetAdminRuntime(rt?: AdminRuntime) { g.__adminRuntime = rt; }
setGuardBootstrap(() => configureGuard(getAdminRuntime().guardDeps));
