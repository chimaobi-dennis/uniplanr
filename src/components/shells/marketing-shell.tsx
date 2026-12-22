import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header-shell";
import { SiteFooter } from "@/components/site-footer";

/** Public pages: floating pill header, footer. Renders the page's <main> landmark. */
export function MarketingShell({ children }: { children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">{children}</main>
      <SiteFooter />
    </>
  );
}
