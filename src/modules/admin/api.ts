import type { Actor, AuditEntry, Permission } from "@/contracts";
export interface AdminApi {
  /** Central check. Every admin route/action calls this; permission derives from the session, never from a URL id. */
  can(actor: Actor, permission: Permission, resource?: { type: string; id: string }): Promise<boolean>;
  requirePermission(actor: Actor, permission: Permission, resource?: { type: string; id: string }): Promise<void>;
  audit: {
    record(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry>;
    list(filter?: { actorId?: string; action?: string; limit?: number }): Promise<AuditEntry[]>;
  };
}
