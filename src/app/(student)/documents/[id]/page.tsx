import { Suspense } from "react";
import { DocumentsSkeleton } from "@/components/skeletons";
import { notFound } from "next/navigation";
import { getAccounts } from "@/modules/accounts";
import { getDocuments } from "@/modules/documents";
import { Workspace } from "../_components/workspace";

export const metadata = { title: "Writing space" };

async function WritingContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAccounts().requireUser();
  const data = await load(actor.userId, id);
  if (!data) notFound();
  const { view, versions, context, interview, usage, limit, start } = data;
  const current = versions.find((v) => v.id === view.project.currentVersionId) ?? versions.at(-1) ?? null;
  return (
    <Workspace
      projectId={id} title={view.title} status={view.project.status} aiBlocked={view.aiBlocked} aiPolicy={start.aiPolicy} notice={start.integrityNotice}
      initialBody={current?.body ?? start.templates[0]?.body ?? ""} hasVersion={!!current} versions={versions.map((v) => ({ id: v.id, number: v.number, by: v.createdBy, at: v.createdAt, words: v.wordCount }))}
      context={context} interview={interview} usage={usage} limit={limit} tone={view.tone} length={view.length}
    />
  );
}

async function load(userId: string, id: string) {
  const docs = getDocuments();
  try {
    const view = await docs.getProject(userId, id);
    const [versions, context, interview, usage, limit, start] = await Promise.all([
      docs.listVersions(userId, id), docs.inspectContext(userId, id), docs.interview(userId, id), docs.usage(userId, id), docs.limitStatus(userId, id),
      docs.getStartInfo(userId, view.project.target, view.project.docType),
    ]);
    return { view, versions, context, interview, usage, limit, start };
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "not_found") return null; // by code: `instanceof` fails across bundled module copies
    throw e;
  }
}

export default function Page(props: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main id="main" className="mx-auto max-w-4xl px-4 py-10"><DocumentsSkeleton /></main>}><WritingContent {...props} /></Suspense>;
}
