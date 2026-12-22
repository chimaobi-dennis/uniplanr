"use client";

import Link, { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

function Pending({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return <span aria-busy={pending || undefined} className={pending ? "opacity-60" : undefined}>{children}{pending ? <span aria-hidden className="ml-1 inline-flex gap-0.5 align-middle"><i className="up-dot size-1 rounded-full bg-current" /><i className="up-dot size-1 rounded-full bg-current" /><i className="up-dot size-1 rounded-full bg-current" /></span> : null}</span>;
}

/** A tab that is a server navigation: shows a pending state the moment it is clicked, and the page keeps its shell (see admin loading.tsx). */
export function TabLink({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={`px-3 py-2 capitalize ${current ? "border-b-2 border-ink font-medium" : "text-muted"}`}>
      <Pending>{children}</Pending>
    </Link>
  );
}
