import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { loadStudent } from "../../_lib/context";

export const metadata: Metadata = { title: "Payment received · Uniplanr" };

/** The provider sends the student here after paying. The plan changes when the provider's webhook confirms, which can lag a moment. */
export default async function UpgradeSuccessPage() {
  const { entitlements } = await loadStudent("/upgrade/success");
  const paid = entitlements.plan !== "free";
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">{paid ? `You are on ${entitlements.plan}` : "Thanks, we are confirming your payment"}</h1>
      <p className="text-sm text-muted">{paid ? "Your plan is active." : "Your plan updates as soon as the payment provider confirms it, usually within a minute. If it still shows Free after a few minutes, reload this page or contact support with your payment receipt."}</p>
      <ButtonLink href="/dashboard">Back to your plan</ButtonLink>
    </div>
  );
}
