"use client";

import Link from "next/link";

/** Admin-wide error boundary: a readable message and the digest to quote (it matches the server log), instead of the bare server error. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-xl rounded-xl border border-danger/30 bg-white p-6 text-sm shadow-sm">
      <h1 className="font-display text-xl font-semibold">This admin page could not load</h1>
      <p className="mt-2 text-ink/70">Something failed on the server while preparing this page. Nothing was changed. Try again, or go back to the dashboard.</p>
      {error.digest ? <p className="mt-3">Reference: <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono">{error.digest}</code> <span className="text-ink/60">(quote this to find the entry in the server log)</span></p> : null}
      <div className="mt-5 flex gap-3">
        <button type="button" onClick={reset} className="rounded-lg bg-ink px-3 py-2 text-white">Try again</button>
        <Link href="/admin/dashboard" className="rounded-lg border border-ink/20 px-3 py-2">Back to dashboard</Link>
      </div>
    </div>
  );
}
