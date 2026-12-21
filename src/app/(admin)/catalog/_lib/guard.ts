import { AppError, type Actor, type Permission } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { getAdmin } from "@/modules/admin";
import { ADMIN_AREA_ROLES } from "./permissions";

export type AdminActor = Actor & { userId: string };
export interface GuardDeps {
  /** Resolves the caller from the SESSION. Never from a URL or body. */
  resolveActor: () => Promise<AdminActor>;
  admin: () => ReturnType<typeof getAdmin>;
}

export const defaultDeps: GuardDeps = {
  resolveActor: () => getAccounts().requireRole(...ADMIN_AREA_ROLES),
  admin: () => getAdmin(),
};

export interface ActionSpec<T> {
  permission: Permission;
  /** audit action name, e.g. "edition.publish" */
  action: string;
  target: (result: T) => { type: string; id: string };
  /** Dangerous actions must carry a reason. */
  reason?: string;
  requireReason?: boolean;
  before?: unknown;
  after?: (result: T) => unknown;
}

/**
 * Every server action and page in this area goes through here: actor from session -> can() -> run -> audit.record.
 * A denied call throws AppError("forbidden") and is audited as `<action>.denied`.
 */
export function createGuard(deps: GuardDeps = defaultDeps) {
  async function requirePage(permission: Permission, resource?: { type: string; id: string }): Promise<AdminActor> {
    const actor = await deps.resolveActor();
    const admin = deps.admin();
    if (!(await admin.can(actor, permission, resource))) {
      await admin.audit.record({ actorId: actor.userId, action: "access.denied", target: resource ?? { type: "permission", id: permission }, reason: permission });
      throw new AppError("forbidden", "You do not have permission to do this.");
    }
    return actor;
  }

  async function run<T>(spec: ActionSpec<T>, fn: (actor: AdminActor) => Promise<T>): Promise<T> {
    const actor = await deps.resolveActor();
    const admin = deps.admin();
    if (!(await admin.can(actor, spec.permission))) {
      await admin.audit.record({ actorId: actor.userId, action: `${spec.action}.denied`, target: { type: "permission", id: spec.permission } });
      throw new AppError("forbidden", "You do not have permission to do this.");
    }
    if (spec.requireReason && !spec.reason?.trim()) throw new AppError("validation_failed", "A reason is required for this action.");
    const result = await fn(actor);
    await admin.audit.record({
      actorId: actor.userId,
      action: spec.action,
      target: spec.target(result),
      before: spec.before,
      after: spec.after?.(result),
      reason: spec.reason,
    });
    return result;
  }
  return { requirePage, run };
}

export const guard = createGuard();
