"use client";

import { RouteError } from "@/components/display/route-error";

/** Sign-in and account pages boundary: renders inside the public shell. */
export default function AuthError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} body="This page could not load. Try again, or go back to the home page." home={{ href: "/", label: "Go to the home page" }} />;
}
