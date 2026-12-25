import { RouteNotFound } from "@/components/display/route-error";

export default function AuthNotFound() {
  return <RouteNotFound body="The link may be old or already used." home={{ href: "/", label: "Go to the home page" }} more={{ href: "/login", label: "Sign in" }} />;
}
