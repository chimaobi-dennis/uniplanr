"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import type { NavItem } from "./nav";

function NavLink({ item, active, compact }: { item: NavItem; active: boolean; compact?: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn("flex items-center gap-3 rounded-xl text-sm font-medium", compact ? "flex-1 flex-col gap-0.5 px-1 py-2 text-xs" : "px-3 py-2.5", active ? "bg-ink text-white" : "text-ink hover:bg-ink/5", compact && active && "bg-brand text-ink")}
    >
      <span aria-hidden>{item.icon}</span>
      {item.label}
      {item.badge && !compact && <span className="ml-auto rounded-full bg-brand px-2 text-xs font-bold text-ink">{item.badge}</span>}
    </Link>
  );
}

/** Student workspace: left nav on desktop, bottom tab bar on mobile. `activeHref` comes from the route (usePathname) in the caller. */
export function StudentShell({ nav, activeHref: activeProp, children, userSlot }: { nav: NavItem[]; activeHref?: string; children: ReactNode; userSlot?: ReactNode }) {
  const pathname = usePathname();
  const activeHref = activeProp ?? pathname;
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <aside aria-label="Student sidebar" className="hidden border-r border-ink/10 p-4 lg:flex lg:flex-col">
        <Link href="/app" className="mb-6 px-3 font-display text-lg font-bold tracking-[0.18em]">UNIPLANR</Link>
        <nav aria-label="Workspace sidebar" className="space-y-1">
          {nav.map((n) => <NavLink key={n.href} item={n} active={activeHref === n.href || activeHref.startsWith(`${n.href}/`)} />)}
        </nav>
        {userSlot && <div className="mt-auto pt-6">{userSlot}</div>}
      </aside>
      <div className="min-w-0 pb-20 lg:pb-0">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:py-10">{children}</div>
      </div>
      <nav aria-label="Workspace tabs" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-ink/10 bg-white px-2 pb-[env(safe-area-inset-bottom)] lg:hidden">
        {nav.slice(0, 5).map((n) => <NavLink key={n.href} item={n} compact active={activeHref === n.href || activeHref.startsWith(`${n.href}/`)} />)}
      </nav>
    </div>
  );
}
