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
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Labeled, Notice, PageHeader, btn, btnPrimary, inputCls, one, type SP } from "../../../_ui";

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
    <div className="mx-auto max-w-4xl p-4">
      <PageHeader title={sc?.name ?? "New scholarship"} desc={e ? `Cycle ${e.cycle}` : "Draft"} actions={e && <Badge tone={e.reviewStatus === "published" ? "green" : "amber"}>{e.reviewStatus}</Badge>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Form action={saveScholarship} className="space-y-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="scholarshipId" value={sc?.id ?? `sch_${id}`} />
        <Card className="mb-4" title="Scheme">
          <div className="grid grid-cols-4 gap-3">
            <Labeled label="Name"><input name="name" required defaultValue={sc?.name} className={inputCls} /></Labeled>
            <Labeled label="Funder"><input name="funder" required defaultValue={sc?.funder} className={inputCls} /></Labeled>
            <Labeled label="Kind"><select name="kind" defaultValue={sc?.kind ?? "external"} className={inputCls}><option>si</option><option>university</option><option>external</option></select></Labeled>
            <Labeled label="Cycle (year)"><input name="cycle" type="number" required defaultValue={e?.cycle ?? 2027} className={inputCls} /></Labeled>
          </div>
        </Card>
        <Card className="mb-4" title="How to apply">
          <div className="grid grid-cols-3 gap-3">
            <Labeled label="Application mode"><select name="applicationMode" defaultValue={r?.applicationMode ?? "unknown"} className={inputCls}>{["separate_application", "automatic_with_admission", "nomination_by_university", "unknown"].map((m) => <option key={m}>{m}</option>)}</select></Labeled>
            <Labeled label="Apply link"><input name="applyUrl" defaultValue={r?.applyUrl} className={inputCls} /></Labeled>
            <Labeled label="Relation to admission"><select name="relation" defaultValue={r?.deadlines.relationToAdmission ?? "unknown"} className={inputCls}>{["fixed_date", "after_admission_offer", "with_admission_application", "unknown"].map((m) => <option key={m}>{m}</option>)}</select></Labeled>
            <Labeled label="Submission deadline"><input type="datetime-local" name="submissionAt" defaultValue={r?.deadlines.submission?.at.slice(0, 16)} className={inputCls} /></Labeled>
            <Labeled label="Time zone"><input name="tz" defaultValue={r?.deadlines.submission?.timeZone ?? "Europe/Stockholm"} className={inputCls} /></Labeled>
            <Labeled label="Recommendation letters"><input name="refCount" type="number" defaultValue={r?.references?.count} className={inputCls} /></Labeled>
          </div>
        </Card>
        <Card className="mb-4" title="Documents and verbatim essay prompts">
          <Labeled label="Documents (one per line: type | word limit)"><textarea name="docs" rows={3} defaultValue={r?.documents.map((d) => `${d.type}${d.wordLimit ? ` | ${d.wordLimit}` : ""}`).join("\n")} className={inputCls} /></Labeled>
          <div className="mt-3"><Labeled label="Essay prompts, exactly as published (one per line: prompt | word limit)"><textarea name="essay" rows={4} defaultValue={r?.essayPrompts.map((p) => `${p.prompt}${p.wordLimit ? ` | ${p.wordLimit}` : ""}`).join("\n")} className={inputCls} /></Labeled></div>
          <div className="mt-3"><Labeled label="Selection criteria (one per line)"><textarea name="criteria" rows={3} defaultValue={r?.selectionCriteria.map((c) => c.criterion).join("\n")} className={inputCls} /></Labeled></div>
        </Card>
        <Card className="mb-4" title="Source and unknowns">
          <div className="grid grid-cols-3 gap-3">
            <Labeled label="Source URL"><input name="sourceUrl" defaultValue={e?.sources[0]?.url} className={inputCls} /></Labeled>
            <Labeled label="Source quote"><input name="sourceQuote" defaultValue={e?.sources[0]?.quote} className={inputCls} /></Labeled>
            <Labeled label="Unknown fields (never guessed)" hint="comma list, e.g. applyUrl,deadlines"><input name="unknownFields" defaultValue={r?.unknownFields.join(",")} className={inputCls} /></Labeled>
          </div>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
        </Card>
        <SubmitButton className={btnPrimary}>Save draft</SubmitButton>
      </Form>
      {e && (
        <>
          <Card className="mb-4" title="Preview this scholarship's plan">
            <p className="mb-2 text-xs text-muted">Steps a student gets when they add this scholarship: generated from the requirements above, with Scholarships-track templates on top. <Link className="underline" href={`/admin/steps?view=map&track=scholarships&scope=scholarship&scholarship=${id}`}>Open in the journey map</Link> to override or add steps for this scholarship only.</p>
            {gaps.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul>}
            {plan && plan.rows.length > 0 ? <ol className="space-y-1 text-sm">{plan.rows.map((r, n) => <li key={r.step.instanceKey} className="flex items-center gap-2"><span className="w-6 text-muted">{n + 1}</span><span className="flex-1">{r.step.template.title}</span><Badge tone={r.source === "generated" ? "gray" : "amber"}>{r.tag}</Badge></li>)}</ol> : <p className="text-sm text-ink-soft">No steps yet. Save the requirements first.</p>}
          </Card>
          <Card className="mb-4" title="Publish">
            {problems.length > 0 ? <ul className="mb-2 list-disc pl-5 text-sm text-red-800">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="mb-2 text-sm text-emerald-800">Ready for review.</p>}
            <Form action={publishScholarship}><input type="hidden" name="id" value={id} /><SubmitButton className={btn} disabled={problems.length > 0}>Approve and publish (manual)</SubmitButton></Form>
          </Card>
          <Card className="mb-4" title={`Programme links (${links.length})`}>
            <ul className="mb-3 text-sm">{links.slice(0, 20).map((l) => <li key={l.programEditionId}>{l.programEditionId} <span className="text-muted">({l.scope}, source {l.source.url})</span></li>)}</ul>
            <Form action={bulkLink} className="grid grid-cols-3 gap-2">
              <input type="hidden" name="scholarshipEditionId" value={id} />
              <select name="universityId" className={inputCls} aria-label="University"><option value="">Any university</option>{universities.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              <input name="field" placeholder="Field" className={inputCls} aria-label="Field" />
              <input name="ids" placeholder="Edition ids (from CSV)" className={inputCls} aria-label="Edition ids" />
              <input name="sourceUrl" required type="url" placeholder="Source URL for these links" className={inputCls} aria-label="Source URL" />
              <input name="reason" required minLength={5} placeholder="Reason" className={inputCls} aria-label="Reason" />
              <SubmitButton className={btn}>Link in bulk</SubmitButton>
            </Form>
          </Card>
        </>
      )}
    </div>
  );
}
