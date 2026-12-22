import { Suspense, type ReactNode } from "react";
import { MarketingShell } from "@/components/shells/marketing-shell";

/** Auth pages read cookies and query strings at request time; stream them behind a boundary (Cache Components). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <MarketingShell>
      <Suspense fallback={<div className="mx-auto max-w-md px-6 py-16 text-sm text-ink/60" aria-busy="true">Loading…</div>}>{children}</Suspense>
    </MarketingShell>
  );
}
