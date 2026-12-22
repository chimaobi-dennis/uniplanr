"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CalendarCheck, FileText, MessageCircle, Settings, UserRound } from "lucide-react";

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
      <nav aria-label="Student" className="hidden border-b border-ink/10 bg-white md:block">
        <ul className="mx-auto flex max-w-6xl gap-1 px-6">
          {items.map(({ href, label, icon: Icon, badge }) => (
            <li key={href}>
              <Link href={href} aria-current={active(href) ? "page" : undefined} className={`relative flex items-center gap-2 px-4 py-3 text-sm font-medium ${active(href) ? "border-b-2 border-ink" : "text-muted hover:text-ink"}`}>
                <Icon className="size-4" aria-hidden />{label}
                {badge && badges[badge] > 0 && <span className="rounded-full bg-brand px-1.5 text-xs font-bold text-ink" aria-label={`${badges[badge]} unread`}>{badges[badge]}</span>}
              </Link>
            </li>
          ))}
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
