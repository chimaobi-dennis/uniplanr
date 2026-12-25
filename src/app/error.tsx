"use client";

import { RouteError } from "@/components/display/route-error";

/** Last boundary below the root layout: catches errors from any area without its own `error.tsx`, including an area's layout. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="main" className="flex-1">
      <RouteError error={error} retry={retry} home={{ href: "/", label: "Go to the home page" }} />
    </main>
  );
}
