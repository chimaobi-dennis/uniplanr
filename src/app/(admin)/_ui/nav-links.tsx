"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeHref } from "./nav-active";

export interface NavItem { href: string; label: string }
const base = "rounded-md px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const cls = (active: boolean, block: boolean) => `${block ? "block " : ""}${base} ${active ? "bg-ink font-medium text-white" : "hover:bg-black/5"}`;

/** Server-rendered stand-in while the pathname is not known yet (prerender of a page with a dynamic segment): same links, none marked. */
export function NavLinksFallback({ items, block = true }: { items: NavItem[]; block?: boolean }) {
  return <>{items.map((n) => <Link key={n.href} href={n.href} className={cls(false, block)}>{n.label}</Link>)}</>;
}

/** Admin nav links that mark the current page (`aria-current="page"` and a filled background). `all` is every nav href, so the longest match wins. */
export function NavLinks({ items, all, block = true }: { items: NavItem[]; all: string[]; block?: boolean }) {
  const current = activeHref(usePathname() ?? "", all);
  return <>{items.map((n) => <Link key={n.href} href={n.href} aria-current={n.href === current ? "page" : undefined} className={cls(n.href === current, block)}>{n.label}</Link>)}</>;
}
