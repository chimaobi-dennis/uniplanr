"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";
import { ASSIGNABLE_ROLES } from "./roles";

const role = z.enum(ASSIGNABLE_ROLES);
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
const rt = () => getAdminRuntime();

/** Both need `roles.assign`, which only the owner holds (admins cannot grant or change roles). */
export const inviteStaff = formAction(
  adminAction("roles.assign", { schema: z.object({ email: z.email(), name: z.string().trim().min(1).max(120), role: role.refine((r) => r !== "student", "Pick a staff role"), reason }), resource: (i) => ({ type: "user", id: i.email.toLowerCase() }) },
    (ctx, i) => rt().users.invite(ctx, { email: i.email, name: i.name, roles: [i.role] })),
  () => "/admin/staff");

export const changeStaffRole = formAction(
  adminAction("roles.assign", { schema: z.object({ userId: z.string().min(1), role, reason }), resource: (i) => ({ type: "user", id: i.userId }) },
    (ctx, i) => rt().users.changeRoles(ctx, { userId: i.userId, roles: i.role === "student" ? [] : [i.role], reason: i.reason })),
  (fd) => (fd.get("back") === "user" ? `/admin/users/${fd.get("userId")}` : "/admin/staff"));
