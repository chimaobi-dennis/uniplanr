import { Suspense } from "react";
import { DocumentsSkeleton } from "@/components/skeletons";
import Link from "next/link";
import { getAccounts } from "@/modules/accounts";
import { getDocuments, documentHref } from "@/modules/documents";
import { UsageSummary } from "./_components/meters";
import { UploadForm } from "./_components/upload-form";

export const metadata = { title: "Your documents" };

async function DocumentsContent({ searchParams }: { searchParams: Promise<{ folder?: string }> }) {
  const { folder } = await searchParams;
  const actor = await getAccounts().requireUser();
  const docs = getDocuments();
  const [projects, files, folders, usage, stories] = await Promise.all([
    docs.listProjects(actor.userId), docs.listFiles(actor.userId, { folderId: folder }), docs.listFolders(actor.userId), docs.usage(actor.userId), docs.listStories(actor.userId),
  ]);
  const visible = projects.filter((p) => !folder || folders.find((f) => f.id === folder)?.target?.id === p.target.id);
  return (
    <main id="main" className="mx-auto max-w-4xl space-y-8 px-4 py-10">
      <h1 className="font-heading text-3xl font-semibold">Your documents</h1>
      <UsageSummary usage={usage} />
      <nav aria-label="Folders" className="flex flex-wrap gap-2">
        <Link href="/documents" aria-current={!folder ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-sm ${!folder ? "bg-ink text-white" : "border-ink/20"}`}>All documents</Link>
        {folders.map((f) => <Link key={f.id} href={`/documents?folder=${f.id}`} aria-current={folder === f.id ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-sm ${folder === f.id ? "bg-ink text-white" : "border-ink/20"}`}>{f.name} ({f.count})</Link>)}
      </nav>
      <section aria-labelledby="writing"><h2 id="writing" className="font-semibold">Written with Uniplanr</h2>
        {visible.length === 0 ? <p className="mt-2 text-sm text-ink/70">Nothing yet. Open a required document from your plan and choose “Write with Uniplanr”.</p> :
          <ul className="mt-2 divide-y divide-ink/10 rounded-xl border border-ink/10">
            {visible.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 p-3 text-sm"><Link className="font-medium underline" href={documentHref(p.id)}>{p.docType.replace(/_/g, " ")} <span className="font-normal text-ink/60">({p.target.id})</span></Link><span className="rounded-full bg-ink/5 px-3 py-0.5">{p.status}</span></li>)}
          </ul>}
      </section>
      <section aria-labelledby="uploads"><h2 id="uploads" className="font-semibold">Uploaded files</h2>
        {files.length === 0 ? <p className="mt-2 text-sm text-ink/70">No uploads yet.</p> :
          <ul className="mt-2 divide-y divide-ink/10 rounded-xl border border-ink/10">
            {files.map((f) => <li key={f.id} className="flex items-center justify-between gap-3 p-3 text-sm"><span>{f.name} <span className="text-ink/60">· {f.docType} · {(f.sizeBytes / 1024).toFixed(0)} KB</span></span><span className="rounded-full bg-ink/5 px-3 py-0.5">{f.review.replace("_", " ")}{f.reviewReason ? `: ${f.reviewReason}` : ""}</span></li>)}
          </ul>}
        <UploadForm />
      </section>
      <section aria-labelledby="stories"><h2 id="stories" className="font-semibold">Your story bank (private)</h2>
        <p className="mt-1 text-sm text-ink/70">Answers from your interviews, reused when you write for another programme. Only you can see them.</p>
        <ul className="mt-2 space-y-2">{stories.map((s) => <li key={s.id} className="rounded-lg border border-ink/10 p-3 text-sm"><p className="font-medium">{s.topic.replace(/_/g, " ")}</p><p className="mt-1 text-ink/80">{s.text}</p></li>)}</ul>
      </section>
    </main>
  );
}

export default function Page(props: { searchParams: Promise<{ folder?: string }> }) {
  return <Suspense fallback={<main id="main" className="mx-auto max-w-4xl px-4 py-10"><DocumentsSkeleton /></main>}><DocumentsContent {...props} /></Suspense>;
}
