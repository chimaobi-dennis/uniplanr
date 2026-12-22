import { AppError } from "@/contracts";
import type { AdminApi } from "./api";
import { decide } from "./can";
import { getAdminRuntime } from "./runtime";

/** The real AdminApi: the same `can()` and the persistent audit writer the console uses (configureAdmin swaps the store in). */
export function createAdminReal(): AdminApi {
  const rt = () => getAdminRuntime();
  const can: AdminApi["can"] = async (actor, permission, resource) => (await decide(actor, permission, resource, rt().facts)).allowed;
  return {
    can,
    async requirePermission(a, p, r) { if (!(await can(a, p, r))) throw new AppError("forbidden", "Not allowed"); },
    audit: {
      record: (e) => rt().audit.record(e),
      async list(f) { return rt().audit.list({ actorId: f?.actorId, action: f?.action, limit: f?.limit }); },
    },
  };
}
