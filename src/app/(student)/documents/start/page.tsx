import { Suspense } from "react";
import { DocumentsSkeleton } from "@/components/skeletons";
import { notFound } from "next/navigation";
import { getAccounts } from "@/modules/accounts";
import { getDocuments, parseTargetParam } from "@/modules/documents";
import { StartForm } from "../_components/start-form";
import { UsageSummary } from "../_components/meters";

export const metadata = { title: "Write with Uniplanr" };

async function StartContent({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const target = parseTargetParam(sp.target);
  const type = sp.type;
  if (!target || !type) notFound();
  const actor = await getAccounts().requireUser();
  const info = await getDocuments().getStartInfo(actor.userId, target, type, { promptId: sp.prompt }).catch((e: unknown) => {
    if ((e as { code?: string })?.code === "not_found") return null;
    throw e;
  });
  if (!info) notFound();
  const r = info.requirement;
  return (
    <main id="main" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="font-heading text-3xl font-semibold">Write with Uniplanr</h1>
      <section aria-labelledby="rules" className="rounded-xl border border-ink/10 p-4">
        <h2 id="rules" className="font-semibold">What this document needs</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {r.wordLimit && <li>Up to {r.wordLimit} words</li>}
          {r.pageLimit && <li>Up to {r.pageLimit} page(s)</li>}
          {r.format && <li>Format: {r.format}</li>}
          {r.instructions && <li>{r.instructions}</li>}
        </ul>
      </section>
      <UsageSummary usage={info.usage} />
      <StartForm target={target} docType={type} promptId={sp.prompt} existingProjectId={info.existingProjectId} aiPolicy={info.aiPolicy} notice={info.integrityNotice} templates={info.templates.map((t) => ({ id: t.id, title: t.title, body: t.body }))} />
    </main>
  );
}

export default function Page(props: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <Suspense fallback={<main id="main" className="mx-auto max-w-4xl px-4 py-10"><DocumentsSkeleton /></main>}><StartContent {...props} /></Suspense>;
}
