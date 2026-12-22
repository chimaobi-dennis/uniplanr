import type { ReactNode } from "react";

export type NavItem = { label: string; href: string; icon?: ReactNode; badge?: string };
export type NavGroup = { heading?: string; items: NavItem[] };
