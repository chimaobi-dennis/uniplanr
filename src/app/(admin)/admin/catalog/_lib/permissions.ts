import type { AdminPermission } from "@/modules/admin";

/** Permission names used by this area. The matrix lives in WS-J1's src/modules/admin/permissions.ts (single source of truth). */
export const P = {
  catalogRead: "catalog.read",
  catalogSubmit: "catalog.submit", // contributor: create/edit own drafts, submit for review
  catalogEdit: "catalog.edit",
  catalogPublish: "catalog.publish", // manager: approve / publish
  rollforward: "catalog.rollforward",
  ingestionRead: "ingestion.read",
  ingestionRun: "ingestion.run",
  scholarshipsEdit: "scholarships.edit",
  scholarshipsPublish: "scholarships.publish",
  universitiesEdit: "universities.edit",
  countriesEdit: "countries.edit",
  stepsEdit: "steps.edit",
  stepsPublish: "steps.publish",
  knowledgeRead: "knowledge.read",
  knowledgeEdit: "knowledge.edit",
  knowledgePublish: "knowledge.publish",
  contentEdit: "blog.edit",
  contentPublish: "blog.publish",
} as const satisfies Record<string, AdminPermission>;
