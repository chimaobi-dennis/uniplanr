import { z } from "zod";
import { IdSchema, InstantSchema } from "./common";

/** ADMIN_PLAN §4. Permissions are named; `can(user, permission, resource)` lives in the admin module. */
export const RoleSchema = z.enum([
  "student",
  "advisor",
  "support",
  "content_editor",
  "catalog_contributor",
  "catalog_manager",
  "admin",
  "owner",
]);
export type Role = z.infer<typeof RoleSchema>;

/** `<area>.<action>`, e.g. users.read, users.impersonate, catalog.publish, billing.refund, ai.routes.edit, knowledge.publish. */
export const PermissionSchema = z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/);
export type Permission = z.infer<typeof PermissionSchema>;

export const SessionSchema = z.object({
  id: IdSchema,
  /** null for anonymous sessions (no signup wall). */
  userId: IdSchema.nullable(),
  anonymousId: IdSchema.nullable(),
  roles: z.array(RoleSchema),
  twoFactorVerified: z.boolean().default(false),
  expiresAt: InstantSchema,
});
export type Session = z.infer<typeof SessionSchema>;

/** The caller as services see it. Derived from the session, never from an id in a URL/body. */
export const ActorSchema = z.object({
  userId: IdSchema.nullable(),
  anonymousId: IdSchema.nullable(),
  roles: z.array(RoleSchema),
  impersonatedBy: IdSchema.optional(),
});
export type Actor = z.infer<typeof ActorSchema>;

export const ConsentRecordSchema = z.object({
  userId: IdSchema,
  kind: z.enum(["terms", "privacy", "analytics", "portal_access_sharing", "sms_opt_in", "marketing_email"]),
  version: z.string(),
  granted: z.boolean(),
  at: InstantSchema,
});
export type ConsentRecord = z.infer<typeof ConsentRecordSchema>;

export const AuditEntrySchema = z.object({
  id: IdSchema,
  actorId: IdSchema,
  action: z.string(),
  target: z.object({ type: z.string(), id: z.string() }),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  reason: z.string().optional(),
  ip: z.string().optional(),
  at: InstantSchema,
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
