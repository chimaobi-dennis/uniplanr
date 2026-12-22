import { redirect } from "next/navigation";
import { guardPage } from "@/modules/admin";

export const instant = false;

/** `/admin` is the console's front door: check the caller like every admin page, then go to the dashboard. */
export default async function AdminIndex(): Promise<never> {
  await guardPage("dashboard.read");
  redirect("/admin/dashboard");
}
