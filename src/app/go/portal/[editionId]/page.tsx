import { apis } from "@/app/(student)/_lib/apis";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AppError } from "@/contracts";
import { resolveHandoff } from "../../_lib/resolve";

export const metadata = { title: "Add to your application · Uniplanr", robots: { index: false } };

export default function PortalHandoffPage(props: PageProps<"/go/portal/[editionId]">) {
  return <Suspense fallback={<p className="p-6 text-sm" role="status">Checking the portal link…</p>}><Handoff {...props} /></Suspense>;
}

async function Handoff({ params, searchParams }: PageProps<"/go/portal/[editionId]">) {
  await connection();
  const { editionId } = await params;
  const sp = await searchParams;
  try { await (await apis()).accounts.requireUser(); } catch (e) {
    if ((e as { code?: string } | null)?.code === "unauthenticated" || (e instanceof AppError && e.code === "unauthenticated")) redirect(`/login?next=${encodeURIComponent(`/go/portal/${editionId}`)}`);
    throw e;
  }
  const { view, urls, decision } = await resolveHandoff(editionId);
  const from = sp.from === "plan" || sp.from === "programme" ? sp.from : undefined;
  const back = from === "plan" ? "/plan" : "/programs";

  if (!decision.ok) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-6" aria-labelledby="h">
        <h1 id="h" className="font-display text-2xl font-semibold">We can&apos;t send you to the portal yet</h1>
        <p role="alert" className="rounded-2xl bg-warning/10 p-4 text-sm">{decision.message}</p>
        <Link href={back} className="font-semibold underline">Back</Link>
      </div>
    );
  }
  const out = `/go/portal/${encodeURIComponent(editionId)}/out${from ? `?from=${from}` : ""}`;
  return (
    <div className="mx-auto max-w-lg space-y-5 p-6" aria-labelledby="h">
      <h1 id="h" className="font-display text-2xl font-semibold">Add {view!.program.name} to your application</h1>
      <p className="text-sm">{view!.university.name} · code <strong>{view!.edition.portal.programCode}</strong></p>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>We open the official admissions portal in this tab.</li>
        <li>Sign in there with your own account. <strong>Uniplanr never asks for your portal login.</strong></li>
        <li>Come back and tap “I added it” on your portal checklist.</li>
      </ol>
      {decision.warnings.map((w) => <p key={w} className="rounded-2xl bg-lilac p-3 text-sm">{w}</p>)}
      {decision.mode === "search_fallback" && <p className="rounded-2xl border border-ink/10 p-3 text-sm">Search the portal for the code <strong>{view!.edition.portal.programCode}</strong>. The link below opens that search.</p>}
      {/* Plain anchor on purpose: the out route logs the click, so it must not be prefetched. */}
      <a href={out} className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand px-6 py-3 text-sm font-semibold hover:bg-brand-strong">{decision.mode === "basket" ? "Continue to the portal" : "Search on the portal"}</a>
      <p className="text-sm"><Link href={back} className="underline">Cancel</Link>{urls ? "" : null}</p>
    </div>
  );
}
