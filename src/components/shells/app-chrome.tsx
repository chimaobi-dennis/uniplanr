"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { MarketingShell } from "./marketing-shell";

/** Route prefixes that bring their own shell (student, admin, chat, dev pages). Everything else is marketing. */
export const APP_PREFIXES = ["/app", "/admin", "/chat", "/design", "/start", "/onboarding"] as const;

export function isAppPath(pathname: string) {
  return APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return isAppPath(pathname) ? <main id="main" className="flex-1">{children}</main> : <MarketingShell>{children}</MarketingShell>;
}
