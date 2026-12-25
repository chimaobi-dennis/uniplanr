import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { canRole, requireStaff, type AdminPermission } from "@/modules/admin";
import { getAccounts } from "@/modules/accounts";
import { logoutAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { NavLinks, NavLinksFallback } from "./_ui/nav-links";

/** Admin shell. Nav only *reflects* permissions; every page re-checks with guardPage(). */
const NAV: { href: string; label: string; perm: AdminPermission; group: string }[] = [
  { href: "/admin/dashboard", label: "Dashboard", perm: "dashboard.read", group: "Overview" },
  { href: "/admin/users", label: "Users", perm: "users.read", group: "People" },
  { href: "/admin/staff", label: "Staff & roles", perm: "roles.assign", group: "People" },
  { href: "/admin/advisors", label: "Advisors", perm: "advisor.read_assigned", group: "People" },
  { href: "/admin/catalog", label: "Catalogue", perm: "catalog.read", group: "Catalogue & content" },
  { href: "/admin/countries", label: "Countries", perm: "countries.edit", group: "Catalogue & content" },
  { href: "/admin/universities", label: "Universities", perm: "universities.edit", group: "Catalogue & content" },
  { href: "/admin/ingestion", label: "Ingestion", perm: "ingestion.read", group: "Catalogue & content" },
  { href: "/admin/scholarships", label: "Scholarships", perm: "scholarships.edit", group: "Catalogue & content" },
  { href: "/admin/steps", label: "Steps", perm: "steps.edit", group: "Catalogue & content" },
  { href: "/admin/knowledge", label: "Knowledge", perm: "knowledge.read", group: "Catalogue & content" },
  { href: "/admin/content", label: "Content", perm: "content.edit", group: "Catalogue & content" },
  { href: "/admin/plans", label: "Plans & coupons", perm: "plans.read", group: "Money" },
  { href: "/admin/payments", label: "Payments", perm: "payments.read", group: "Money" },
  { href: "/admin/payments/providers", label: "Payment providers", perm: "billing.providers.read", group: "Money" },
  { href: "/admin/email", label: "Email & SMS", perm: "email.read", group: "Comms" },
  { href: "/admin/ai", label: "AI console", perm: "ai.read", group: "Platform" },
  { href: "/admin/system", label: "System", perm: "system.read", group: "Platform" },
  { href: "/admin/system/audit", label: "Audit log", perm: "audit.read", group: "Platform" },
];

/** Staff-only and per-request: opt out of the static shell so auth redirects return a real 3xx (a streamed redirect would be a 200). */
export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  let roles;
  try { ({ actor: { roles } } = await requireStaff()); }
  catch (e) {
    if ((e as { code?: string } | null)?.code === "unauthenticated") redirect("/login?next=/admin/dashboard");
    if ((e as { details?: { reason?: string } } | null)?.details?.reason === "two_factor_required") redirect("/login?step=2fa&next=/admin/dashboard");
    redirect("/");
  }
  const me = await getAccounts().whoAmI();
  const items = NAV.filter((n) => canRole(roles, n.perm));
  const groups = [...new Set(items.map((n) => n.group))];
  const all = items.map((n) => n.href);
  const links = (list: typeof items) => list.map((n) => ({ href: n.href, label: n.label }));
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
  // The links that mark the current page read the pathname in the browser; the fallback is the same list with nothing marked.
  const nav = (list: typeof items, block: boolean) => <Suspense fallback={<NavLinksFallback items={links(list)} block={block} />}><NavLinks items={links(list)} all={all} block={block} /></Suspense>;
  return (
    <div data-admin-shell className="flex min-h-screen bg-black/[0.02] text-sm">
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 overflow-y-auto border-r border-black/10 bg-white p-3 min-[900px]:block" aria-label="Admin navigation">
        <Link href="/admin/dashboard" className={`mb-4 block rounded-md px-2 font-display text-lg font-semibold ${focus}`}>Uniplanr admin</Link>
        {groups.map((g) => (
          <nav key={g} className="mb-3" aria-label={g}>
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{g}</div>
            {nav(items.filter((n) => n.group === g), true)}
          </nav>
        ))}
        <div className="mt-4 border-t border-black/10 pt-3" aria-label="Account">
          <div className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Account</div>
          <p className="truncate px-2 py-1 text-xs text-muted" title={me?.email}>{me?.name || me?.email}</p>
          <Link href="/settings" className={`block rounded-md px-2 py-1.5 hover:bg-black/5 ${focus}`}>Account settings</Link>
          <Link href="/" className={`block rounded-md px-2 py-1.5 hover:bg-black/5 ${focus}`}>View site</Link>
          <form action={logoutAction}><SubmitButton className={`block w-full rounded-md px-2 py-1.5 text-left hover:bg-black/5 ${focus}`}>Sign out</SubmitButton></form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <details className="border-b border-black/10 bg-white p-2 min-[900px]:hidden"><summary className={`cursor-pointer rounded-md px-2 font-medium ${focus}`}>Menu</summary>
          <nav className="grid grid-cols-2 gap-1 pt-2" aria-label="Admin navigation (menu)">{nav(items, false)}
            <form action={logoutAction}><SubmitButton className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-black/5 ${focus}`}>Sign out</SubmitButton></form></nav>
        </details>
        {/* The site-wide "Skip to content" link (root layout) jumps to #main. Pages render inside this landmark and must not add their own <main>. */}
        <main id="main" className="mx-auto max-w-[1400px] p-5">{children}</main>
      </div>
    </div>
  );
}

