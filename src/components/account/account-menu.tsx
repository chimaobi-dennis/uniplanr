import Link from "next/link";
import { cache } from "react";
import { connection } from "next/server";
import { getAccounts, isStaff, needsTwoFactor } from "@/modules/accounts";
import { logoutAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { links } from "@/lib/links";

/** One lookup per request, shared by the header, mobile menu and footer. */
export const whoAmI = cache(async () => {
  await connection(); // per-request: never prerendered into the static shell (and never swallowed by the catch below)
  try { return await getAccounts().whoAmI(); } catch { return null; }
});

/** Server-rendered from the session. Wrap in <Suspense> (reads cookies): the shell stays static and prerendered. */
export async function AccountMenu({ variant = "desktop" }: { variant?: "desktop" | "mobile" | "footer" }) {
  const me = await whoAmI();
  if (!me) {
    if (variant === "footer") return <Link href="/login" className="text-sm text-white/70 hover:text-white">Sign in</Link>;
    return (
      <>
        <Link href="/login" className={variant === "mobile" ? "rounded-xl px-3 py-2.5 text-sm font-medium text-white/90 hover:bg-white/10" : "hidden text-sm font-medium text-white/80 hover:text-white sm:inline"}>Sign in</Link>
        {variant === "mobile" ? <ButtonLink href={links.getStarted} className="mt-2">Get Started</ButtonLink> : <ButtonLink href={links.getStarted} className="hidden !px-5 !py-2 sm:inline-flex">Get Started</ButtonLink>}
      </>
    );
  }
  const needs2fa = needsTwoFactor(me.roles) && !me.twoFactorVerified;
  const staff = isStaff(me.roles) && !needs2fa;
  const label = me.name?.trim() || me.email;
  const home = needs2fa
    ? { href: me.twoFactorEnabled ? "/2fa" : "/2fa?setup=1", text: "Finish two-factor sign-in" }
    : staff ? { href: "/admin/dashboard", text: "Admin" } : { href: "/dashboard", text: "Dashboard" };
  // Staff pending 2FA are not admitted anywhere yet; students get their plan and settings.
  const items = needs2fa ? [home] : [home, ...(staff ? [] : [{ href: "/plan", text: "My plan" }]), { href: "/settings", text: "Account settings" }];
  const signOut = (cls: string) => (
    <form action={logoutAction}><SubmitButton className={cls}>Sign out</SubmitButton></form>
  );
  if (variant === "footer") {
    return (
      <div className="text-sm text-white/70">
        <p>Signed in as <span className="font-medium text-white">{label}</span></p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Link href={home.href} className="hover:text-white">{home.text}</Link>
          {signOut("hover:text-white")}
        </div>
      </div>
    );
  }
  if (variant === "mobile") {
    return (
      <div className="mt-2 border-t border-white/10 pt-2">
        <p className="px-3 py-1 text-xs text-white/60">Signed in as {label}</p>
        {items.map((i) => <Link key={i.href} href={i.href} className="block rounded-xl px-3 py-2.5 text-sm font-medium text-white/90 hover:bg-white/10">{i.text}</Link>)}
        {signOut("w-full rounded-xl px-3 py-2.5 text-left text-sm font-medium text-white/90 hover:bg-white/10")}
      </div>
    );
  }
  return (
    <details className="group relative hidden md:block" data-account-menu>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 text-sm font-medium hover:bg-white/15 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-brand text-xs font-bold text-ink">{label.slice(0, 1).toUpperCase()}</span>
        <span className="max-w-[10rem] truncate">{label}</span>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl bg-white p-2 text-ink shadow-xl ring-1 ring-ink/10">
        <p className="truncate px-3 py-1.5 text-xs text-muted">{me.email}</p>
        {items.map((i) => <Link key={i.href} href={i.href} className="block rounded-xl px-3 py-2 text-sm hover:bg-ink/5">{i.text}</Link>)}
        {signOut("w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-ink/5")}
      </div>
    </details>
  );
}

export function AccountMenuSkeleton() {
  return <span aria-hidden className="hidden h-9 w-28 animate-pulse rounded-full bg-white/10 sm:inline-block" />;
}
