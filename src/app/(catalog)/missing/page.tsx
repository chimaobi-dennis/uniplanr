import type { Metadata } from "next";
import ProgramNotFound from "../programs/[slug]/not-found";

/** Target of the proxy's rewrite for unknown programme/university slugs (served with a real 404 status). */
export const metadata: Metadata = { title: "Not found", robots: { index: false } };

export default function Missing() {
  return <ProgramNotFound />;
}
