import { isStaff } from "@/modules/accounts";
import type { Role } from "@/contracts";

/** Where a signed-in person lands by default: staff in the admin console, students in their dashboard. */
export function homeFor(roles: readonly Role[]): string {
  return isStaff(roles) ? "/admin/dashboard" : "/dashboard";
}

/** The page after a successful sign-in. A `next` the person actually asked for wins; the form default "/" means "no preference". */
export function landingPath(next: string, roles: readonly Role[]): string {
  return next === "/" || next === "" ? homeFor(roles) : next;
}
