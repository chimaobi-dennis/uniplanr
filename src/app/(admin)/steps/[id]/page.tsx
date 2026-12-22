import { notFound } from "next/navigation";
import { guardPage } from "@/modules/admin";
import { getGuides } from "@/modules/guides";
import { P } from "../../catalog/_lib/permissions";
import { publishTemplate } from "../actions";
import { Builder } from "./builder";
import { Badge, Card, Flash, PageHeader, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";

export default async function StepEditor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const ctx = await guardPage(P.stepsEdit);
  const { id } = await params;
  const q = await searchParams;
  const guides = getGuides();
  const [all, tracks] = await Promise.all([guides.listTemplates(), guides.listTracks()]);
  const t = all.find((x) => x.id === id);
  if (!t) notFound();
  const canPublish = ctx.actor.roles.some((r) => ["catalog_manager", "admin", "owner"].includes(r));
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title={t.title} sub={`${t.key} · v${t.version}`} actions={<Badge tone={t.status === "published" ? "good" : "warn"}>{t.status}</Badge>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Builder initial={t} tracks={tracks.map((x) => ({ key: x.key, name: x.name }))} siblingKeys={all.filter((x) => x.trackKey === t.trackKey && x.id !== t.id).map((x) => x.key)} />
      {canPublish && (
        <Card title="Publish a new version">
          <p className="mb-2 text-sm">Use “Preview affected plans” in the builder first. Completed steps and student answers are never changed.</p>
          <form action={publishTemplate} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="id" value={t.id} />
            <label className="text-sm"><input type="checkbox" name="addToExisting" /> Also add to existing plans (open steps only)</label>
            <input name="reason" required minLength={5} className={`${input} max-w-xs`} placeholder="Reason" aria-label="Reason" />
            <button className={btnPrimary}>Publish (manual)</button>
          </form>
        </Card>
      )}
    </main>
  );
}
