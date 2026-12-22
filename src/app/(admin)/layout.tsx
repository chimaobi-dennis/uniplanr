import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AppError } from "@/contracts";
import { canRole, requireStaff, type AdminPermission } from "@/modules/admin";

/** Admin shell. Nav only *reflects* permissions; every page re-checks with guardPage(). */
const NAV: { href: string; label: string; perm: AdminPermission; group: string }[] = [
  { href: "/admin/dashboard", label: "Dashboard", perm: "dashboard.read", group: "Overview" },
  { href: "/admin/users", label: "Users", perm: "users.read", group: "People" },
  { href: "/admin/advisors", label: "Advisors", perm: "advisor.read_assigned", group: "People" },
  { href: "/admin/catalog", label: "Catalogue", perm: "catalog.read", group: "Catalogue & content" },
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

async function AdminShell({ children }: { children: ReactNode }) {
  let roles;
  try { ({ actor: { roles } } = await requireStaff()); }
  catch (e) {
    if (e instanceof AppError && e.code === "unauthenticated") redirect("/login?next=/admin/dashboard");
    if (e instanceof AppError && e.details?.reason === "two_factor_required") redirect("/login?step=2fa&next=/admin/dashboard");
    redirect("/");
  }
  const items = NAV.filter((n) => canRole(roles, n.perm));
  const groups = [...new Set(items.map((n) => n.group))];
  return (
    <div data-admin-shell className="flex min-h-screen bg-black/[0.02] text-sm">
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 overflow-y-auto border-r border-black/10 bg-white p-3 min-[900px]:block" aria-label="Admin navigation">
        <Link href="/admin/dashboard" className="mb-4 block px-2 font-display text-lg font-semibold">Uniplanr admin</Link>
        {groups.map((g) => (
          <nav key={g} className="mb-3" aria-label={g}>
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{g}</div>
            {items.filter((n) => n.group === g).map((n) => <Link key={n.href} href={n.href} className="block rounded-md px-2 py-1.5 hover:bg-black/5 focus:outline-none focus:ring-2 focus:ring-brand">{n.label}</Link>)}
          </nav>
        ))}
      </aside>
      <div className="min-w-0 flex-1">
        <details className="border-b border-black/10 bg-white p-2 min-[900px]:hidden"><summary className="cursor-pointer px-2 font-medium">Menu</summary>
          <nav className="grid grid-cols-2 gap-1 pt-2">{items.map((n) => <Link key={n.href} href={n.href} className="rounded-md px-2 py-1.5 hover:bg-black/5">{n.label}</Link>)}</nav>
        </details>
        <main className="mx-auto max-w-[1400px] p-5">{children}</main>
      </div>
    </div>
  );
}

/** The shell reads the session cookie, so it streams behind a boundary (Cache Components). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted" role="status">Loading admin…</p>}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
