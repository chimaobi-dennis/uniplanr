"use client";

import { RouteError } from "@/components/display/route-error";

/** Student workspace boundary: renders inside the student layout, so the navigation stays usable. */
export default function StudentError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} body="This page could not load. Your plan, documents and profile are unchanged. Try again, or go back to your dashboard." home={{ href: "/dashboard", label: "Back to dashboard" }} />;
}
