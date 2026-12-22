import { Suspense, type ReactNode } from "react";
import { AuthFormSkeleton } from "@/components/skeletons";
import { MarketingShell } from "@/components/shells/marketing-shell";

/** Auth pages read cookies and query strings at request time; stream them behind a boundary (Cache Components). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <MarketingShell>
      <Suspense fallback={<AuthFormSkeleton />}>{children}</Suspense>
    </MarketingShell>
  );
}
