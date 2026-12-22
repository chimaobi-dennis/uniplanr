import { Suspense } from "react";
import { endImpersonationAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { whoAmI } from "./account-menu";

/** Always visible while staff view the site as someone else: who, until when, and the way back. Never shown otherwise. */
async function Banner() {
  const me = await whoAmI();
  if (!me?.impersonation) return null;
  const until = new Date(me.impersonation.expiresAt).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return (
    <div role="alert" className="sticky top-0 z-[300] flex flex-wrap items-center justify-center gap-3 bg-amber-300 px-4 py-2 text-sm font-medium text-black">
      <span>Viewing as {me.name?.trim() || me.email}. Everything you do is logged. Ends automatically at {until} UTC.</span>
      <form action={endImpersonationAction}><SubmitButton className="rounded-md bg-black px-3 py-1 text-white">Return to admin</SubmitButton></form>
    </div>
  );
}
export function ImpersonationBanner() { return <Suspense fallback={null}><Banner /></Suspense>; }
