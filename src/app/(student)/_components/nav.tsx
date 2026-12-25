"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CalendarCheck, FileText, LogOut, MessageCircle, Settings, UserRound } from "lucide-react";
import { logoutAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export interface NavBadges { inbox: number; advisor: number }
const items = [
  { href: "/dashboard", label: "Home", icon: CalendarCheck },
  { href: "/plan", label: "Plan", icon: FileText },
  { href: "/advisor", label: "Advisor", icon: MessageCircle, badge: "advisor" as const },
  { href: "/inbox", label: "Inbox", icon: Bell, badge: "inbox" as const },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function StudentNav({ badges }: { badges: NavBadges }) {
  const path = usePathname();
  const active = (h: string) => path === h || path.startsWith(`${h}/`);
  return (
    <>
      {/* Small screens: the tab bar holds five entries, so Settings and Sign out live in this top bar. */}
      <div className="flex items-center justify-between gap-3 border-b border-ink/10 bg-white px-4 py-2 md:hidden">
        <Link href="/dashboard" className="font-display text-base font-bold tracking-[0.18em]">UNIPLANR</Link>
        <div className="flex items-center gap-1">
          <Link href="/settings" aria-current={active("/settings") ? "page" : undefined} className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm ${active("/settings") ? "font-bold text-ink" : "text-muted"}`}>
            <Settings className="size-4" aria-hidden />Settings
          </Link>
          <form action={logoutAction}>
            <SubmitButton className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-muted"><LogOut className="size-4" aria-hidden />Sign out</SubmitButton>
          </form>
        </div>
      </div>
      <nav aria-label="Student" className="hidden border-b border-ink/10 bg-white md:block">
        <ul className="mx-auto flex max-w-6xl items-center gap-1 px-6">
          {items.map(({ href, label, icon: Icon, badge }) => (
            <li key={href}>
              <Link href={href} aria-current={active(href) ? "page" : undefined} className={`relative flex items-center gap-2 px-4 py-3 text-sm font-medium ${active(href) ? "border-b-2 border-ink" : "text-muted hover:text-ink"}`}>
                <Icon className="size-4" aria-hidden />{label}
                {badge && badges[badge] > 0 && <span className="rounded-full bg-brand px-1.5 text-xs font-bold text-ink" aria-label={`${badges[badge]} unread`}>{badges[badge]}</span>}
              </Link>
            </li>
          ))}
          <li className="ml-auto">
            <form action={logoutAction}>
              <SubmitButton className="flex items-center gap-2 px-4 py-3 text-sm font-medium text-muted hover:text-ink"><LogOut className="size-4" aria-hidden />Sign out</SubmitButton>
            </form>
          </li>
        </ul>
      </nav>
      <nav aria-label="Student" className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-white md:hidden">
        <ul className="grid grid-cols-5">
          {items.slice(0, 5).map(({ href, label, icon: Icon, badge }) => (
            <li key={href}>
              <Link href={href} aria-current={active(href) ? "page" : undefined} className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${active(href) ? "font-bold text-ink" : "text-muted"}`}>
                <Icon className="size-5" aria-hidden />{label}
                {badge && badges[badge] > 0 && <span className="absolute right-3 top-1.5 rounded-full bg-brand px-1.5 text-[10px] font-bold text-ink" aria-label={`${badges[badge]} unread`}>{badges[badge]}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
