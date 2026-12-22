/**
 * Named permissions and the role matrix (ADMIN_PLAN §4). Permissions are `<area>.<action>`.
 * This file is the single source of truth: `can()` reads it, the RBAC matrix test iterates it,
 * and screens only *reflect* it (the server always re-checks).
 */
import type { Role } from "@/contracts";

export const PERMISSIONS = [
  // dashboard / system
  "dashboard.read",
  "system.read", "system.settings.edit", "system.flags.edit", "system.jobs.read", "system.jobs.retry",
  "audit.read", "audit.export",
  // users
  "users.read", "users.read_pii", "users.edit", "users.suspend", "users.force_logout", "users.invite",
  "users.merge", "users.notes", "users.export", "users.message", "users.bulk_message",
  "users.entitlements.edit", "users.grants.create",
  "users.impersonate", "users.conversations.read", "users.documents.read",
  "users.gdpr.read", "users.gdpr.execute", "roles.assign",
  // advisor workspace
  "advisor.read_assigned", "advisor.notes", "advisor.messages", "advisor.documents.review",
  "advisor.assign", "advisor.portal_access.reveal",
  // billing
  "plans.read", "plans.edit", "coupons.read", "coupons.edit",
  "payments.read", "billing.refund", "billing.providers.read", "billing.providers.edit", "billing.providers.test",
  // email/SMS
  "email.read", "email.templates.edit", "email.rules.edit", "email.queue.retry", "email.send_test", "email.providers.test",
  // AI console
  "ai.read", "ai.models.edit", "ai.routes.edit", "ai.routes.activate", "ai.killswitch", "ai.providers.edit",
  // catalogue & content (owned by WS-J2 screens; permissions live here so there is one matrix)
  "catalog.read", "catalog.submit", "catalog.edit", "catalog.publish", "catalog.rollforward",
  "ingestion.read", "ingestion.run", "scholarships.edit", "scholarships.publish",
  "steps.edit", "steps.publish", "knowledge.read", "knowledge.edit", "knowledge.publish",
  "universities.edit", "content.edit", "content.publish", "blog.edit", "blog.publish",
  // countries: which countries Uniplanr supports as study destinations (owner/admin only)
  "countries.edit",
] as const;
export type AdminPermission = (typeof PERMISSIONS)[number];

const ALL = PERMISSIONS as readonly AdminPermission[];
const pick = (...p: AdminPermission[]) => p;
const except = (...p: AdminPermission[]) => ALL.filter((x) => !p.includes(x));

/**
 * Owner has everything. Admin has everything except what only the owner may do (provider keys,
 * role assignment, audit export, GDPR execution, refunds). Nobody but the assigned advisor can
 * reveal portal access: it is deliberately in NO other role (admin and owner included).
 */
export const ROLE_PERMISSIONS: Record<Role, readonly AdminPermission[]> = {
  student: [],
  owner: ALL.filter((p) => p !== "advisor.portal_access.reveal"),
  admin: except(
    "billing.providers.edit", "roles.assign", "audit.export", "users.gdpr.execute", "billing.refund",
    "advisor.portal_access.reveal",
  ),
  support: pick(
    "dashboard.read", "users.read", "users.notes", "users.force_logout", "users.invite", "users.message",
    "users.gdpr.read", "payments.read", "plans.read", "email.read", "advisor.read_assigned",
  ),
  advisor: pick(
    "advisor.read_assigned", "advisor.notes", "advisor.messages", "advisor.documents.review",
    "advisor.portal_access.reveal", "users.notes",
  ),
  content_editor: pick("dashboard.read", "knowledge.read", "knowledge.edit", "content.edit", "blog.edit", "steps.edit", "email.read"),
  catalog_contributor: pick("catalog.read", "catalog.submit", "ingestion.read"),
  catalog_manager: pick(
    "dashboard.read", "catalog.read", "catalog.submit", "catalog.edit", "catalog.publish", "catalog.rollforward",
    "ingestion.read", "ingestion.run", "scholarships.edit", "scholarships.publish", "universities.edit",
    "knowledge.read", "knowledge.edit", "knowledge.publish", "steps.edit", "steps.publish", "content.publish", "blog.publish",
  ),
};

/** Roles that may open the admin app at all. */
export const ADMIN_APP_ROLES: readonly Role[] = ["owner", "admin", "support", "advisor", "content_editor", "catalog_contributor", "catalog_manager"];

/** Roles that must have 2FA verified in the session (all staff). */
export const TWO_FACTOR_ROLES: readonly Role[] = ADMIN_APP_ROLES;

/** Permissions that need a stated reason and write an audit entry with it. */
export const REASON_REQUIRED: ReadonlySet<AdminPermission> = new Set<AdminPermission>([
  "users.entitlements.edit", "users.grants.create", "users.impersonate", "users.conversations.read", "users.documents.read",
  "billing.refund", "users.suspend", "users.merge", "users.gdpr.execute", "roles.assign", "users.bulk_message",
  "advisor.portal_access.reveal", "users.edit", "billing.providers.edit", "ai.killswitch", "countries.edit",
]);

/** Sensitive reads: always audited, even though they change nothing. */
export const SENSITIVE_READS: ReadonlySet<AdminPermission> = new Set<AdminPermission>([
  "users.conversations.read", "users.documents.read", "users.read_pii", "users.export", "advisor.portal_access.reveal",
  "audit.read", "billing.providers.read",
]);

/** Max session ages (minutes). Admin sessions are shorter than the student app (ADMIN_PLAN §4). */
export const ADMIN_SESSION_MAX_MINUTES = 60;
export const RECENT_LOGIN_MINUTES = 15;
/** Permissions that also demand a recent re-login (provider keys, refunds, role changes). */
export const RECENT_LOGIN_REQUIRED: ReadonlySet<AdminPermission> = new Set<AdminPermission>([
  "billing.providers.edit", "billing.refund", "roles.assign", "users.gdpr.execute", "advisor.portal_access.reveal",
]);
