"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";

type Home = { href: string; label: string };

/** The digest Next.js attaches to server errors; it matches the server log entry. Never the message itself. */
export function errorDigest(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("digest" in error)) return undefined;
  const d = (error as { digest?: unknown }).digest;
  return typeof d === "string" && d ? d : undefined;
}

/** Fallback for `error.tsx` boundaries: a plain explanation, a retry, a way home, and the digest as a reference. */
export function RouteError({ error, retry, title = "Something went wrong", body = "This page could not load. Nothing you saved was lost. Try again, or go back.", home }: { error: unknown; retry: () => void; title?: string; body?: string; home: Home }) {
  useEffect(() => { console.error(error); }, [error]);
  const digest = errorDigest(error);
  return (
    <section role="alert" className="mx-auto w-full max-w-xl px-6 py-16 text-center">
      <h1 className="font-display text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-sm text-muted">{body}</p>
      {digest && <p className="mt-4 text-xs text-muted">Reference: <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-ink">{digest}</code></p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink href={home.href} variant="outline">{home.label}</ButtonLink>
      </div>
    </section>
  );
}

/** Body for `not-found.tsx` pages. */
export function RouteNotFound({ title = "This page could not be found", body, home, more }: { title?: string; body: string; home: Home; more?: Home }) {
  return (
    <section className="mx-auto w-full max-w-xl px-6 py-16 text-center">
      <h1 className="font-display text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-sm text-muted">{body}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href={home.href}>{home.label}</ButtonLink>
        {more && <ButtonLink href={more.href} variant="outline">{more.label}</ButtonLink>}
      </div>
    </section>
  );
}
