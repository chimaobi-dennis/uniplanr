"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import type { NavGroup } from "./nav";

/** Dense back-office layout: fixed 13rem sidebar from 1024px, compact type, top bar for context and actions. */
export function AdminShell({ groups, activeHref: activeProp, title, actions, children }: { groups: NavGroup[]; activeHref?: string; title: string; actions?: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const activeHref = activeProp ?? pathname;
  return (
    <div className="min-h-dvh bg-ink/[.02] text-[13px] lg:grid lg:grid-cols-[13rem_1fr]">
      <aside aria-label="Admin sidebar" className="border-b border-ink/10 bg-ink p-3 text-white lg:min-h-dvh lg:border-b-0">
        <Link href="/admin" className="mb-3 block px-2 font-display text-sm font-bold tracking-[0.18em]">UNIPLANR <span className="text-brand">ADMIN</span></Link>
        <nav aria-label="Admin" className="flex gap-4 overflow-x-auto lg:flex-col lg:gap-3">
          {groups.map((g, i) => (
            <div key={g.heading ?? i} className="flex shrink-0 gap-1 lg:block lg:space-y-0.5">
              {g.heading && <p className="hidden px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-white/50 lg:block">{g.heading}</p>}
              {g.items.map((it) => {
                const active = activeHref === it.href || activeHref.startsWith(`${it.href}/`);
                return (
                  <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2 whitespace-nowrap rounded-lg px-2 py-1.5 font-medium", active ? "bg-brand text-ink" : "text-white/80 hover:bg-white/10")}>
                    <span aria-hidden>{it.icon}</span>{it.label}
                    {it.badge && <span className="ml-auto rounded-full bg-white/15 px-1.5 text-[11px]">{it.badge}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 bg-white px-4 py-2.5">
          <h1 className="font-display text-base font-semibold">{title}</h1>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
