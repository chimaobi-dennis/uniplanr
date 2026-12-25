import { createAdminFake } from "./fake";
import { selectModule } from "../_shared/select";
import { createAdminReal } from "./real";
export type { AdminApi } from "./api";
export { createAdminFake } from "./fake";
export const getAdmin = selectModule("admin", { fake: () => createAdminFake(), real: createAdminReal });

// Public surface for other workstreams and for src/app/(admin)/**.
export { can, canRole, decide } from "./can";
export type { Resource, ResourceFacts, Decision } from "./can";
export { PERMISSIONS, ROLE_PERMISSIONS, ADMIN_APP_ROLES, REASON_REQUIRED, SENSITIVE_READS } from "./permissions";
export type { AdminPermission } from "./permissions";
export { authorize, guardPage, requireStaff, adminAction, adminRoute, reflect, configureGuard } from "./guard";
export type { AdminContext, ActionResult, GuardDeps, AdminSession } from "./guard";
export { createAuditWriter, createMemoryAuditStore, scrub } from "./audit";
export type { AuditWriter, AuditStore, StoredAudit } from "./audit";
import { getAdminRuntime } from "./runtime";
export { getAdminRuntime, createAdminRuntime, resetAdminRuntime } from "./runtime";
export type { AdminRuntime } from "./runtime";
export * from "./types";
export { EXPORT_COLUMNS } from "./services/users";
export { renderTemplate, extractVars } from "./services/comms";

/** For other modules (documents advisor sharing): is `advisorId` the currently assigned advisor of `studentId`? */
export async function isAssigned(studentId: string, advisorId: string): Promise<boolean> {
  return getAdminRuntime().facts.isAssigned(advisorId, studentId);
}
export { configureAdmin } from "./configure";
export type { AdminDeps, ConfigureResult } from "./configure";
export { createSqlAuditStore, SQL_DDL_EXTRA } from "./sql-audit";
export { aiConsole, billingReads } from "./facades";
export type { AiConsole, BillingReads } from "./facades";
export * from "./ports";
export { createSqlUserOverrides } from "./services/users-sql";
export { createSqlBillingOverrides } from "./services/billing-sql";
export { STALE_EDITION_DAYS } from "./services/dashboard-sql";
export { createSqlAdvisorOverrides, ADVISOR_SLA_HOURS } from "./services/advisors-sql";
export { createSqlCommsOverrides } from "./services/comms-sql";
export { createSqlSystemOverrides, KNOWN_JOBS } from "./services/system-sql";
export { createSqlDashboardOverrides } from "./services/dashboard-sql";
export { createAiConfigRepo } from "./config-repos";
export { PAGE_SIZES, DEFAULT_PAGE_SIZE, parsePaging, pageOf, clampPage, createCatalogLists } from "./services/catalog-lists";
export type { CatalogLists, Paging, Paged, EditionListFilter, EditionListRow, ProgrammeListRow, UniversityListRow, MergeImpact } from "./services/catalog-lists";
export { createSqlCatalogLists } from "./services/catalog-lists-sql";
