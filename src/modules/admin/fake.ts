import { AppError, type AuditEntry, type Role } from "@/contracts";
import type { AdminApi } from "./api";

const prefixes: Partial<Record<Role, string[]>> = {
  owner: ["*"], admin: ["*"],
  support: ["users.read"], advisor: ["advisor."], content_editor: ["knowledge.", "blog."],
  catalog_contributor: ["catalog.submit"], catalog_manager: ["catalog."],
};

export function createAdminFake(): AdminApi {
  const log: AuditEntry[] = [];
  const can: AdminApi["can"] = async (actor, permission) =>
    actor.roles.some((r) => (prefixes[r] ?? []).some((p) => p === "*" || permission === p || (p.endsWith(".") && permission.startsWith(p))));
  return {
    can,
    async requirePermission(a, p, r) { if (!(await can(a, p, r))) throw new AppError("forbidden", "Not allowed"); },
    audit: {
      async record(e) { const x: AuditEntry = { ...e, id: `a${log.length + 1}`, at: new Date().toISOString() }; log.push(x); return x; },
      async list(f) { return log.filter((x) => (!f?.actorId || x.actorId === f.actorId) && (!f?.action || x.action === f.action)).slice(-(f?.limit ?? 100)); },
    },
  };
}
