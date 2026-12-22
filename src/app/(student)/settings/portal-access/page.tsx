import { ButtonLink } from "@/components/ui/button";
import { PortalAccessPanel } from "../../_components/portal-access-panel";
import { loadStudent } from "../../_lib/context";
import { shareStatus } from "../../_lib/portal-access";

export const metadata = { title: "Portal access sharing · Uniplanr" };

export default async function PortalAccessPage() {
  const { userId, entitlements } = await loadStudent("/settings/portal-access");
  const { active, history } = await shareStatus(userId);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Portal access sharing</h1>
      {!entitlements.features.advisor && !active ? (
        <div className="space-y-3"><p className="text-sm">This is only for students with an assigned Premium advisor. You never need it: Uniplanr works without your portal login.</p><ButtonLink href="/pricing?from=advisor" variant="outline">See Premium</ButtonLink></div>
      ) : <PortalAccessPanel active={active ? { sharedAt: active.sharedAt, expiresAt: active.expiresAt } : undefined} history={history} />}
    </div>
  );
}
