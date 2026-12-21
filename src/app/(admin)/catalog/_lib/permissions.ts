import type { Permission, Role } from "@/contracts";

/**
 * Permission names used by the catalogue/content admin (WS-J2).
 * WS-J1 owns the role -> permission table; see docs/workstreams/status/WS-J2.md (Asks) for what each role needs.
 */
export const P = {
  catalogRead: "catalog.read",
  catalogSubmit: "catalog.submit", // contributor: create/edit drafts, submit for review
  catalogEdit: "catalog.edit",
  catalogPublish: "catalog.publish", // manager: approve / publish
  catalogImport: "catalog.import",
  ingestionRun: "catalog.ingestion.run",
  ingestionReview: "catalog.ingestion.review",
  scholarshipsEdit: "catalog.scholarships.edit",
  scholarshipsPublish: "catalog.scholarships.publish",
  stepsEdit: "steps.edit",
  stepsPublish: "steps.publish",
  stepsAi: "steps.ai",
  knowledgeEdit: "knowledge.edit",
  knowledgePublish: "knowledge.publish",
  contentEdit: "blog.edit",
  contentPublish: "blog.publish",
} as const satisfies Record<string, Permission>;

/** Roles allowed to reach the admin area at all (page-level pre-check; `can()` still decides per action). */
export const ADMIN_AREA_ROLES: Role[] = ["catalog_contributor", "catalog_manager", "content_editor", "admin", "owner"];
