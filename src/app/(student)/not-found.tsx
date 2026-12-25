import { RouteNotFound } from "@/components/display/route-error";

/** `notFound()` from student pages (a plan, step or scholarship that does not exist or is not yours). */
export default function StudentNotFound() {
  return <RouteNotFound body="It does not exist, or it is not part of your plan." home={{ href: "/dashboard", label: "Back to dashboard" }} more={{ href: "/plan", label: "Open your plan" }} />;
}
