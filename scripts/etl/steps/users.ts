import { mapEntitlement, mapUserRole, mapUserStatus } from "../mapping/enums";
import type { EtlStep } from "../types";
import { str, toDate } from "../util";
import { runRowStep, track } from "./shared";

/** users -> app_user (+ role, + subscription honouring unexpired paid access). bcrypt hashes are kept; credits are ignored. */
export const usersStep: EtlStep = {
  name: "users",
  legacyTable: "users",
  run: (ctx) =>
    runRowStep(ctx, "user", "users", (row, result) => {
      const email = str(row, "email")?.toLowerCase();
      if (!email || !email.includes("@")) return { kind: "quarantine", reason: "invalid_email" };
      const role = mapUserRole({ role: row.role as never, isAdmin: row.isAdmin as never, adminAccess: row.adminAccess as never });
      const status = mapUserStatus(row.status as never);
      const ent = mapEntitlement({ tier: row.subscription_tier as never, expiresAt: toDate(row.subscription_expires_at), now: ctx.now });
      for (const m of [role, status, ent]) track(result, m);
      return {
        kind: "migrate",
        data: {
          email, name: str(row, "name"), passwordHash: str(row, "password"), // bcrypt, kept so students keep their password
          emailVerifiedAt: toDate(row.email_verified_at), status: status.value, role: role.value, roleFlags: role.flags,
          subscription: ent.value.planKey === "free" ? null : ent.value,
          country: str(row, "country"), createdAt: toDate(row.created_at),
          // NOT copied: credits*, stripe/pm columns, remember_token, two-factor columns (students re-enrol)
        },
      };
    }),
};
