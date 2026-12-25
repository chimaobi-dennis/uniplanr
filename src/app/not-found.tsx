import type { Metadata } from "next";
import { RouteNotFound } from "@/components/display/route-error";
import { links } from "@/lib/links";

export const metadata: Metadata = { title: "Page not found – Uniplanr" };

/** Unmatched URLs, and `notFound()` from any area without its own `not-found.tsx`. Static: reads no cookies. */
export default function RootNotFound() {
  return (
    <main id="main" className="flex-1">
      <RouteNotFound body="The link may be old, or the page may have moved." home={{ href: "/", label: "Go to the home page" }} more={{ href: links.programs, label: "Browse programmes" }} />
    </main>
  );
}
