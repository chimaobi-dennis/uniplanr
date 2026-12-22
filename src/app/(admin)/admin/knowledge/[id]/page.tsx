import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import Link from "next/link";
import { getKnowledge } from "@/modules/knowledge";
import { getGuides } from "@/modules/guides";
import { levelsOf, relatedSteps } from "../_lib/related";
import { P } from "../../catalog/_lib/permissions";
import { getStore } from "../../catalog/_lib/store";
import { listStudyDestinations } from "../../catalog/_lib/repo";
import { knowledgePublishProblems } from "../../catalog/_lib/staleness";
import { publishKnowledge, rollbackKnowledge, saveKnowledge } from "../actions";
import { Card, Field, Flash, PageHeader, btn, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function KnowledgeEditor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, { id }, q] = await Promise.all([guardPage(P.knowledgeEdit), params, searchParams]);
  const [e, templates, destinations] = await Promise.all([getKnowledge().getEntry(id), getGuides().listTemplates(), listStudyDestinations()]);
  const related = e ? relatedSteps(e, templates) : [];
  const versions = getStore().knowledgeVersions.get(id) ?? [];
  const problems = e ? knowledgePublishProblems(e) : [];
  return (
    <main className="mx-auto max-w-4xl p-4">
      <PageHeader title={e?.title ?? "New fact"} sub={e ? `v${e.version} · ${e.status} · a fact the chat can cite, not a student step` : "Draft. A fact the chat can cite, not a student step."} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Form action={saveKnowledge} className="space-y-3">
        <input type="hidden" name="id" value={id} />
        <Field label="Title"><input name="title" required defaultValue={e?.title} className={input} /></Field>
        <Field label="Body"><textarea name="body" rows={10} defaultValue={e?.body} className={input} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Tags (comma)"><input name="tags" defaultValue={e?.tags.join(", ")} className={input} /></Field>
          <Field label="Country" hint={`ISO codes, comma separated. Study destinations: ${destinations.map((c) => `${c.name} (${c.code})`).join(", ") || "none yet"}. Empty = every country.`}><input name="countries" list="study-destination-codes" defaultValue={e?.appliesTo.countries.join(", ")} className={input} /><datalist id="study-destination-codes">{destinations.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist></Field>
          <Field label="Track" hint="admission, scholarships, visa, pre-arrival (comma separated)"><input name="tracks" defaultValue={e?.appliesTo.tracks.join(", ")} className={input} /></Field>
          <Field label="Level" hint="bachelor, master, doctoral (comma separated)"><input name="levels" defaultValue={e ? levelsOf(e).join(", ") : ""} className={input} /></Field>
          <Field label="Source URL"><input name="sourceUrl" type="url" defaultValue={e?.sourceUrl} className={input} /></Field>
          <Field label="Last verified"><input name="lastVerified" type="date" defaultValue={e?.lastVerified?.slice(0, 10)} className={input} /></Field>
          <Field label="Re-verify after (days)"><input name="reverifyAfterDays" type="number" defaultValue={e?.reverifyAfterDays ?? 180} className={input} /></Field>
        </div>
        <Field label="Reason"><input name="reason" className={input} /></Field>
        <SubmitButton className={btnPrimary}>Save as draft (new version)</SubmitButton>
      </Form>
      {e && (
        <>
          <Card title="Preview: how chat sees it">
            <p className="text-sm font-medium">{e.title}</p><p className="whitespace-pre-wrap text-sm">{e.body.slice(0, 400)}</p>
            <p className="mt-1 text-xs text-neutral-600">Source: {e.sourceUrl ?? "none (cannot be cited)"} · verified {e.lastVerified?.slice(0, 10) ?? "never"}</p>
          </Card>
          <div id="related"><Card title={`Related steps (${related.length})`}>
            <p className="mb-2 text-xs text-neutral-600">Steps in the same track and country as this fact. Derived from the tags above: change the tags to change the links.</p>
            {related.length === 0 ? <p className="text-sm text-neutral-700">No steps match yet. Tag this fact with a track (and country) to link it.</p> : <ul className="list-disc pl-5 text-sm">{related.map((t) => <li key={t.id}><Link className="underline" href={`/admin/steps/${t.id}`}>{t.title}</Link> <span className="text-xs text-neutral-500">{t.trackKey} · {t.scope.level === "destination" ? t.scope.country : t.scope.level}</span></li>)}</ul>}
          </Card></div>
          <Card title="Publish">
            {problems.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <Form action={publishKnowledge}><input type="hidden" name="id" value={id} /><SubmitButton className={btn} disabled={problems.length > 0}>Publish (manual)</SubmitButton></Form>
          </Card>
          <Card title={`Version history (${versions.length})`}>
            {versions.map((v) => (
              <Form key={v.version} action={rollbackKnowledge} className="mb-1 flex items-center gap-2 text-sm"><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={v.version} /><span>v{v.version}: {v.title}</span>
                <input name="reason" required minLength={5} placeholder="Reason" className={`${input} max-w-xs`} aria-label="Reason" /><SubmitButton className={btn}>Restore as draft</SubmitButton></Form>
            ))}
          </Card>
        </>
      )}
    </main>
  );
}
