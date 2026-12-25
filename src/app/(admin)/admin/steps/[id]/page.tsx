import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { guardPage } from "@/modules/admin";
import Link from "next/link";
import { getGuides } from "@/modules/guides";
import { listKnowledge } from "../../catalog/_lib/repo";
import { relatedKnowledge } from "../../knowledge/_lib/related";
import { scopeLabel } from "../_lib/scope";
import { P } from "../../catalog/_lib/permissions";
import { publishTemplate } from "../actions";
import { BuilderLoader } from "./builder-loader";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Notice, PageHeader, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function StepEditor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const guides = getGuides();
  const [ctx, { id }, q, all, tracks] = await Promise.all([guardPage(P.stepsEdit), params, searchParams, guides.listTemplates(), guides.listTracks()]);
  const knowledge = await listKnowledge().catch(() => []);
  const t = all.find((x) => x.id === id);
  if (!t) notFound();
  const canPublish = ctx.actor.roles.some((r) => ["catalog_manager", "admin", "owner"].includes(r));
  const facts = relatedKnowledge(t, knowledge);
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title={t.title} desc={`${t.key} · v${t.version} · scope: ${scopeLabel(t.scope)} (${t.scope.mode})`} actions={<Badge tone={t.status === "published" ? "green" : "amber"}>{t.status}</Badge>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <BuilderLoader initial={t} tracks={tracks.map((x) => ({ key: x.key, name: x.name }))} siblingKeys={all.filter((x) => x.trackKey === t.trackKey && x.id !== t.id).map((x) => x.key)} />
      <Card className="mb-4" title={`Related facts for the chat (${facts.length})`}>
        {facts.length === 0 ? <p className="text-sm text-ink-soft">No knowledge entries are tagged for this track{t.scope.level === "destination" ? " and country" : ""}. Facts are what the chat cites; this step is what the student does.</p> : <ul className="list-disc pl-5 text-sm">{facts.map((f) => <li key={f.id}><Link className="underline" href={`/admin/knowledge/${f.id}`}>{f.title}</Link> <span className="text-xs text-muted">{f.status}</span></li>)}</ul>}
      </Card>
      {canPublish && (
        <Card className="mb-4" title="Publish a new version">
          <p className="mb-2 text-sm">Use “Preview affected plans” in the builder first. Completed steps and student answers are never changed.</p>
          <Form action={publishTemplate} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="id" value={t.id} />
            <label className="text-sm"><input type="checkbox" name="addToExisting" /> Also add to existing plans (open steps only)</label>
            <input name="reason" required minLength={5} className={`${inputCls} max-w-xs`} placeholder="Reason" aria-label="Reason" />
            <SubmitButton className={btnPrimary}>Publish (manual)</SubmitButton>
          </Form>
        </Card>
      )}
    </div>
  );
}
