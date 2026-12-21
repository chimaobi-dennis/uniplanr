import { redirect } from "next/navigation";
import { loadStudent } from "../_lib/context";

export default async function PlanIndex() {
  const { guide } = await loadStudent("/plan");
  redirect(guide ? `/plan/${guide.id}` : "/chat?intent=plan");
}
