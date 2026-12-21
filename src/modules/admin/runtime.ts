/** Wires state, audit writer, guard and services. One instance per process (survives dev HMR via globalThis). */
import { getAccounts } from "@/modules/accounts";
import { createAuditWriter, type AuditWriter } from "./audit";
import { configureGuard, type AdminSession } from "./guard";
import type { ResourceFacts } from "./can";
import { createState, type AdminState } from "./store";
import { createUserService } from "./services/users";

export interface AdminRuntime {
  state: AdminState; audit: AuditWriter; facts: ResourceFacts;
  users: ReturnType<typeof createUserService>;
}

async function requestInfo() {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? undefined, userAgent: h.get("user-agent") ?? undefined };
  } catch { return {}; }
}

export function createAdminRuntime(opts: { users?: number; getSession?: () => Promise<AdminSession | null> } = {}): AdminRuntime {
  const state = createState(opts.users);
  const audit = createAuditWriter();
  const facts: ResourceFacts = {
    isAssigned: (advisorId, studentId) => state.assignments.some((a) => a.advisorId === advisorId && a.studentId === studentId),
    rolesOf: (id) => (state.users.get(id) ?? state.staff.get(id))?.roles ?? [],
  };
  configureGuard({ getSession: opts.getSession ?? (() => getAccounts().getSession()), getRequestInfo: requestInfo, facts, audit, now: () => new Date() });
  return { state, audit, facts, users: createUserService(state) };
}

const g = globalThis as unknown as { __adminRuntime?: AdminRuntime };
export function getAdminRuntime(): AdminRuntime { return (g.__adminRuntime ??= createAdminRuntime()); }
export function resetAdminRuntime(rt?: AdminRuntime) { g.__adminRuntime = rt; }
