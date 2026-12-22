import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { getScholarshipAdmin, listScholarshipLinks, listUniversities } from "../../catalog/_lib/repo";
import Link from "next/link";
import { getGuides } from "@/modules/guides";
import { planGaps, previewScholarshipPlan } from "../../steps/_lib/scholarship-plan";
import { publishProblems } from "../../catalog/_lib/scholarships";
import { bulkLink, publishScholarship, saveScholarship } from "../actions";
import { Badge, Card, Field, Flash, PageHeader, btn, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ScholarshipEditor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, { id }, q] = await Promise.all([guardPage(P.scholarshipsEdit), params, searchParams]);
  const [found, links, universities] = await Promise.all([getScholarshipAdmin(id), listScholarshipLinks(id), listUniversities()]);
  const e = found?.edition;
  const sc = found?.scholarship;
  const r = e?.requirements;
  const problems = e ? publishProblems(e) : [];
  const guides = getGuides();
  const plan = e && sc ? previewScholarshipPlan({ scholarship: sc, edition: e, templates: await guides.listTemplates({ trackKey: "scholarships" }), tracks: await guides.listTracks() }) : null;
  const gaps = e ? planGaps(e) : [];
  return (
    <main className="mx-auto max-w-4xl p-4">
      <PageHeader title={sc?.name ?? "New scholarship"} sub={e ? `Cycle ${e.cycle}` : "Draft"} actions={e && <Badge tone={e.reviewStatus === "published" ? "good" : "warn"}>{e.reviewStatus}</Badge>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Form action={saveScholarship} className="space-y-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="scholarshipId" value={sc?.id ?? `sch_${id}`} />
        <Card title="Scheme">
          <div className="grid grid-cols-4 gap-3">
            <Field label="Name"><input name="name" required defaultValue={sc?.name} className={input} /></Field>
            <Field label="Funder"><input name="funder" required defaultValue={sc?.funder} className={input} /></Field>
            <Field label="Kind"><select name="kind" defaultValue={sc?.kind ?? "external"} className={input}><option>si</option><option>university</option><option>external</option></select></Field>
            <Field label="Cycle (year)"><input name="cycle" type="number" required defaultValue={e?.cycle ?? 2027} className={input} /></Field>
          </div>
        </Card>
        <Card title="How to apply">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Application mode"><select name="applicationMode" defaultValue={r?.applicationMode ?? "unknown"} className={input}>{["separate_application", "automatic_with_admission", "nomination_by_university", "unknown"].map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Apply link"><input name="applyUrl" defaultValue={r?.applyUrl} className={input} /></Field>
            <Field label="Relation to admission"><select name="relation" defaultValue={r?.deadlines.relationToAdmission ?? "unknown"} className={input}>{["fixed_date", "after_admission_offer", "with_admission_application", "unknown"].map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Submission deadline"><input type="datetime-local" name="submissionAt" defaultValue={r?.deadlines.submission?.at.slice(0, 16)} className={input} /></Field>
            <Field label="Time zone"><input name="tz" defaultValue={r?.deadlines.submission?.timeZone ?? "Europe/Stockholm"} className={input} /></Field>
            <Field label="Recommendation letters"><input name="refCount" type="number" defaultValue={r?.references?.count} className={input} /></Field>
          </div>
        </Card>
        <Card title="Documents and verbatim essay prompts">
          <Field label="Documents (one per line: type | word limit)"><textarea name="docs" rows={3} defaultValue={r?.documents.map((d) => `${d.type}${d.wordLimit ? ` | ${d.wordLimit}` : ""}`).join("\n")} className={input} /></Field>
          <div className="mt-3"><Field label="Essay prompts, exactly as published (one per line: prompt | word limit)"><textarea name="essay" rows={4} defaultValue={r?.essayPrompts.map((p) => `${p.prompt}${p.wordLimit ? ` | ${p.wordLimit}` : ""}`).join("\n")} className={input} /></Field></div>
          <div className="mt-3"><Field label="Selection criteria (one per line)"><textarea name="criteria" rows={3} defaultValue={r?.selectionCriteria.map((c) => c.criterion).join("\n")} className={input} /></Field></div>
        </Card>
        <Card title="Source and unknowns">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Source URL"><input name="sourceUrl" defaultValue={e?.sources[0]?.url} className={input} /></Field>
            <Field label="Source quote"><input name="sourceQuote" defaultValue={e?.sources[0]?.quote} className={input} /></Field>
            <Field label="Unknown fields (never guessed)" hint="comma list, e.g. applyUrl,deadlines"><input name="unknownFields" defaultValue={r?.unknownFields.join(",")} className={input} /></Field>
          </div>
          <Field label="Reason"><input name="reason" className={input} /></Field>
        </Card>
        <SubmitButton className={btnPrimary}>Save draft</SubmitButton>
      </Form>
      {e && (
        <>
          <Card title="Preview this scholarship's plan">
            <p className="mb-2 text-xs text-neutral-600">Steps a student gets when they add this scholarship: generated from the requirements above, with Scholarships-track templates on top. <Link className="underline" href={`/admin/steps?view=map&track=scholarships&scope=scholarship&scholarship=${id}`}>Open in the journey map</Link> to override or add steps for this scholarship only.</p>
            {gaps.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul>}
            {plan && plan.rows.length > 0 ? <ol className="space-y-1 text-sm">{plan.rows.map((r, n) => <li key={r.step.instanceKey} className="flex items-center gap-2"><span className="w-6 text-neutral-500">{n + 1}</span><span className="flex-1">{r.step.template.title}</span><Badge tone={r.source === "generated" ? "neutral" : "warn"}>{r.tag}</Badge></li>)}</ol> : <p className="text-sm text-neutral-700">No steps yet. Save the requirements first.</p>}
          </Card>
          <Card title="Publish">
            {problems.length > 0 ? <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="mb-2 text-sm text-green-800">Ready for review.</p>}
            <Form action={publishScholarship}><input type="hidden" name="id" value={id} /><SubmitButton className={btn} disabled={problems.length > 0}>Approve and publish (manual)</SubmitButton></Form>
          </Card>
          <Card title={`Programme links (${links.length})`}>
            <ul className="mb-3 text-sm">{links.slice(0, 20).map((l) => <li key={l.programEditionId}>{l.programEditionId} <span className="text-neutral-500">({l.scope}, source {l.source.url})</span></li>)}</ul>
            <Form action={bulkLink} className="grid grid-cols-3 gap-2">
              <input type="hidden" name="scholarshipEditionId" value={id} />
              <select name="universityId" className={input} aria-label="University"><option value="">Any university</option>{universities.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              <input name="field" placeholder="Field" className={input} aria-label="Field" />
              <input name="ids" placeholder="Edition ids (from CSV)" className={input} aria-label="Edition ids" />
              <input name="sourceUrl" required type="url" placeholder="Source URL for these links" className={input} aria-label="Source URL" />
              <input name="reason" required minLength={5} placeholder="Reason" className={input} aria-label="Reason" />
              <SubmitButton className={btn}>Link in bulk</SubmitButton>
            </Form>
          </Card>
        </>
      )}
    </main>
  );
}
