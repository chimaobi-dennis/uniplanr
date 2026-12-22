import type { ReactNode } from "react";
import { MarketingShell } from "@/components/shells/marketing-shell";

/** Public site: header, footer and the page's <main>. App areas (admin, student, chat) bring their own shells. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <MarketingShell>{children}</MarketingShell>;
}
