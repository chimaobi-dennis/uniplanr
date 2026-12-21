import type { Permission, Role } from "@/contracts";

/**
 * Default role → permission map (ADMIN_PLAN §4). Names are `<area>.<action>`.
 * WS-J1 owns `can(user, permission, resource)` (scoping, advisor assignment, audit); this is the data it reads.
 * Roles are additive; `owner` ⊇ `admin`.
 */
const student: Permission[] = ["profile.read_own", "profile.write_own", "data.export_own", "account.delete_own"];
const advisor: Permission[] = ["students.read_assigned", "students.note_assigned", "documents.review_assigned", "threads.write_assigned"];
const support: Permission[] = ["users.read", "users.resend_verification", "users.force_logout", "profiles.read", "notifications.read"];
const contentEditor: Permission[] = ["content.read", "content.edit", "knowledge.read", "knowledge.edit", "steps.read", "steps.edit"];
const catalogContributor: Permission[] = ["catalog.read", "catalog.submit", "scholarships.submit", "ingestion.read"];
const catalogManager: Permission[] = [...catalogContributor, "catalog.publish", "catalog.review", "scholarships.publish", "knowledge.publish", "steps.publish", "ingestion.review"];
const admin: Permission[] = [
  ...support, ...contentEditor, ...catalogManager,
  "users.write", "users.suspend", "users.impersonate", "users.export", "users.delete", "users.invite", "roles.grant_staff",
  "billing.read", "billing.refund", "plans.edit", "email.edit", "ai.read", "ai.routes.edit", "system.read", "audit.read_own_actions",
];
const owner: Permission[] = [...admin, "roles.grant_admin", "audit.read", "system.edit", "billing.providers.edit", "ai.providers.edit"];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  student, advisor: [...student, ...advisor], support: [...student, ...support], content_editor: [...student, ...contentEditor],
  catalog_contributor: [...student, ...catalogContributor], catalog_manager: [...student, ...catalogManager],
  admin: [...student, ...admin], owner: [...student, ...owner],
};

export const STAFF_ROLES: readonly Role[] = ["advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"];
/** Roles that must pass 2FA and get the shorter admin session. */
export const ADMIN_2FA_ROLES: readonly Role[] = ["support", "catalog_manager", "admin", "owner"];

export const isStaff = (roles: readonly Role[]): boolean => roles.some((r) => STAFF_ROLES.includes(r));
export const needsTwoFactor = (roles: readonly Role[]): boolean => roles.some((r) => ADMIN_2FA_ROLES.includes(r));

export function permissionsFor(roles: readonly Role[]): Permission[] {
  return [...new Set(roles.flatMap((r) => ROLE_PERMISSIONS[r] ?? []))].sort();
}
export const hasPermission = (roles: readonly Role[], p: Permission): boolean => permissionsFor(roles).includes(p);
