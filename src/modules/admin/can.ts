/**
 * The one central permission check (ADMIN_PLAN §4). Pure and synchronous; resource-scoped rules
 * take their facts (assignments, target roles) from a `ResourceFacts` port so they stay testable.
 * Authority comes from the Actor (derived from the session) — never from an id in a URL or body.
 */
import type { Actor, Role } from "@/contracts";
import { ROLE_PERMISSIONS, type AdminPermission } from "./permissions";

export interface Resource { type: string; id: string }

export interface ResourceFacts {
  /** Is `studentId` currently assigned to advisor `advisorId`? */
  isAssigned(advisorId: string, studentId: string): Promise<boolean> | boolean;
  /** Roles held by a user (for "cannot impersonate owner"). */
  rolesOf(userId: string): Promise<Role[]> | Role[];
}

export const noFacts: ResourceFacts = { isAssigned: () => false, rolesOf: () => [] };

export type Decision = { allowed: true } | { allowed: false; reason: string };

const hasRolePermission = (roles: readonly Role[], p: AdminPermission) => roles.some((r) => ROLE_PERMISSIONS[r]?.includes(p));

/** Permissions an impersonating session may never use (it acts as the student). */
const BLOCKED_WHILE_IMPERSONATING = (p: string) => p.startsWith("billing.") || p.startsWith("payments.") || p === "roles.assign" || p.startsWith("users.impersonate");

export async function decide(
  actor: Actor,
  permission: string,
  resource: Resource | undefined,
  facts: ResourceFacts = noFacts,
): Promise<Decision> {
  const p = permission as AdminPermission;
  if (!actor.userId) return { allowed: false, reason: "unauthenticated" };
  if (actor.impersonatedBy && BLOCKED_WHILE_IMPERSONATING(permission)) return { allowed: false, reason: "blocked_while_impersonating" };
  if (!hasRolePermission(actor.roles, p)) return { allowed: false, reason: "role_lacks_permission" };

  // Advisors see and act only on assigned students.
  const advisorOnly = actor.roles.includes("advisor") && !actor.roles.some((r) => r === "owner" || r === "admin" || r === "support");
  const privileged = actor.roles.some((r) => r === "owner" || r === "admin");
  const scopedToStudent = p.startsWith("advisor.") && p !== "advisor.assign" && (p !== "advisor.read_assigned" || !!resource);
  if (!privileged && (scopedToStudent || (advisorOnly && p === "users.notes"))) {
    if (!resource || resource.type !== "student") return { allowed: false, reason: "resource_required" };
    if (!(await facts.isAssigned(actor.userId, resource.id))) return { allowed: false, reason: "not_assigned" };
  }
  // Portal access: only the currently assigned advisor, no other role, no exceptions.
  if (p === "advisor.portal_access.reveal" && !actor.roles.includes("advisor")) return { allowed: false, reason: "advisor_only" };

  if (p === "users.impersonate") {
    if (!resource || resource.type !== "user") return { allowed: false, reason: "resource_required" };
    if (resource.id === actor.userId) return { allowed: false, reason: "self" };
    const target = await facts.rolesOf(resource.id);
    if (target.includes("owner")) return { allowed: false, reason: "owner_not_impersonable" };
    if (target.includes("admin") && !actor.roles.includes("owner")) return { allowed: false, reason: "admin_needs_owner" };
  }
  // Privilege escalation guard: you cannot touch your own roles.
  if (p === "roles.assign" && resource?.id === actor.userId) return { allowed: false, reason: "self_role_change" };

  return { allowed: true };
}

export async function can(actor: Actor, permission: string, resource?: Resource, facts?: ResourceFacts): Promise<boolean> {
  return (await decide(actor, permission, resource, facts)).allowed;
}

/** Synchronous, resource-free check for UI reflection only (nav items). Never a substitute for the server check. */
export function canRole(roles: readonly Role[], permission: AdminPermission): boolean {
  return hasRolePermission(roles, permission);
}
