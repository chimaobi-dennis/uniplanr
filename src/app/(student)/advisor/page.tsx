import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MessageCircle } from "lucide-react";
import { AdvisorThread } from "../_components/advisor-thread";
import { loadStudent } from "../_lib/context";
import { listThread, unreadAdvisorCount } from "../_lib/store";

export const metadata = { title: "Advisor · Uniplanr" };

export default async function AdvisorPage() {
  const { userId, entitlements } = await loadStudent("/advisor");
  if (!entitlements.features.advisor) {
    return <EmptyState icon={<MessageCircle />} title="Talk to a human advisor" body="Premium gives you a named advisor who reviews your documents and answers in this thread. Your plan and deadlines stay free." action={<ButtonLink href="/pricing?from=advisor">See Premium</ButtonLink>} />;
  }
  const messages = (await listThread(userId)).map(({ id, at, from, body }) => ({ id, at, from, body }));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Your advisor</h1>
      <AdvisorThread messages={messages} hadUnread={(await unreadAdvisorCount(userId)) > 0} />
      <p className="text-sm"><a className="font-semibold underline" href="/settings/portal-access">Portal access sharing (optional)</a></p>
    </div>
  );
}
