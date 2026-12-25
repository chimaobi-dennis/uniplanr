import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { guardPage } from "@/modules/admin";
import { P } from "../../_lib/permissions";
import { getEditionAdmin, listCodeHistory } from "../../_lib/repo";
import { publishEdition, saveEdition, sendBackEdition } from "../../actions";
import { ROWS } from "../../_lib/requirements-form";
import type { Provenance } from "@/contracts";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Labeled, Notice, PageHeader, btn, btnPrimary, inputCls, one, type SP } from "../../../../_ui";

function Src({ name, p }: { name: string; p?: Provenance }) {
  return (
    <div className="mt-1 grid grid-cols-3 gap-2 text-xs">
      <input name={`${name}.sourceUrl`} defaultValue={p?.source?.url} placeholder="Source URL" className={inputCls} aria-label={`${name} source URL`} />
      <input name={`${name}.quote`} defaultValue={p?.source?.quote} placeholder="Source quote" className={inputCls} aria-label={`${name} source quote`} />
      <input type="date" name={`${name}.verifiedAt`} defaultValue={p?.verifiedAt?.slice(0, 10)} className={inputCls} aria-label={`${name} last verified`} />
    </div>
  );
}
const dt = (iso?: string) => iso?.slice(0, 16) ?? "";

export default async function EditionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [ctx, { id }, q] = await Promise.all([guardPage(P.catalogRead), params, searchParams]);
  const found = await getEditionAdmin(id);
  if (!found) notFound();
  const { view: v, submission } = found;
  const e = v.edition, r = e.requirements;
  const history = await listCodeHistory(e.programId);
  const canPublish = ctx.actor.roles.some((x) => ["catalog_manager", "admin", "owner"].includes(x));
  const readOnly = e.reviewStatus === "published";
  const pad = <T,>(a: T[]) => [...a, ...Array.from({ length: Math.max(0, ROWS - a.length) }, () => undefined as T | undefined)];
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title={`${v.program.name} · ${e.programCode}`} desc={`${v.university.name} · ${e.intakeTerm} ${e.academicYear}`} actions={<><Badge>{e.status}</Badge><Badge tone={readOnly ? "green" : "amber"}>{e.reviewStatus}</Badge></>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {e.needsVerification.length > 0 && <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">Needs verification: {e.needsVerification.join(", ")}</p>}
      <Form action={saveEdition}>
        <input type="hidden" name="id" value={e.id} />
        <fieldset disabled={readOnly} className="space-y-4">
          <Card className="mb-4" title="Identity and lifecycle">
            <div className="grid grid-cols-3 gap-3">
              <Labeled label="Programme code (changes yearly)"><input name="programCode" defaultValue={e.programCode} className={inputCls} /></Labeled>
              <Labeled label="Public status"><select name="status" defaultValue={e.status} className={inputCls}>{["expected", "open", "closed", "archived"].map((s) => <option key={s}>{s}</option>)}</select></Labeled>
              <Labeled label="Needs verification (comma list)"><input name="needsVerification" defaultValue={e.needsVerification.join(", ")} className={inputCls} /></Labeled>
            </div>
            <p className="mt-2 text-xs text-muted">Code history: {history.map((h) => h.code).join(" → ")}. Old codes keep resolving.</p>
          </Card>
          <Card className="mb-4" title="Deadlines (stored with the institution's time zone)">
            <div className="grid grid-cols-3 gap-3">
              <Labeled label="Application deadline"><input type="datetime-local" name="dl.application" defaultValue={dt(e.deadlines.application?.at)} className={inputCls} /></Labeled>
              <Labeled label="Documents deadline"><input type="datetime-local" name="dl.documents" defaultValue={dt(e.deadlines.documents?.at)} className={inputCls} /></Labeled>
              <Labeled label="Time zone (IANA)"><input name="tz" defaultValue={e.deadlines.application?.timeZone ?? v.university.timeZone} className={inputCls} /></Labeled>
            </div>
            <Src name="deadlines" p={e.deadlines.provenance} />
          </Card>
          <Card className="mb-4" title="Tuition and fees">
            <div className="grid grid-cols-4 gap-3">
              <Labeled label="Tuition total"><input name="tuitionTotal.amount" defaultValue={e.tuition.tuitionTotal ? e.tuition.tuitionTotal.amountMinor / 100 : ""} className={inputCls} /></Labeled>
              <Labeled label="Application fee"><input name="applicationFee.amount" defaultValue={e.tuition.applicationFee ? e.tuition.applicationFee.amountMinor / 100 : ""} className={inputCls} /></Labeled>
              <Labeled label="Currency"><input name="currency" defaultValue={e.tuition.tuitionTotal?.currency ?? "SEK"} className={inputCls} /></Labeled>
              <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="euFree" defaultChecked={e.tuition.euFree} />Free for EU/EEA</label>
            </div>
          </Card>
          <Card className="mb-4" title="Requirements: degree and grade">
            <div className="grid grid-cols-3 gap-3">
              <Labeled label="Minimum degree level"><select name="degree.minLevel" defaultValue={r.degree?.minLevel ?? ""} className={inputCls}><option value="">none</option>{["secondary", "bachelor", "master", "phd"].map((s) => <option key={s}>{s}</option>)}</select></Labeled>
              <Labeled label="Accepted fields (comma)"><input name="degree.acceptedFields" defaultValue={r.degree?.acceptedFields.join(", ")} className={inputCls} /></Labeled>
              <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="degree.mandatory" defaultChecked={r.degree?.mandatory ?? true} />Mandatory</label>
            </div>
            <Src name="degree" p={r.degree?.provenance} />
            <div className="mt-3 grid grid-cols-3 gap-3">
              <Labeled label="Minimum grade scale"><input name="grade.scale" defaultValue={r.grade?.minimum?.scale} className={inputCls} placeholder="gpa_4" /></Labeled>
              <Labeled label="Minimum grade value"><input name="grade.value" defaultValue={r.grade?.minimum?.value} className={inputCls} /></Labeled>
              <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="grade.mandatory" defaultChecked={r.grade?.mandatory} />Mandatory</label>
            </div>
            <Src name="grade" p={r.grade?.provenance} />
          </Card>
          <Card className="mb-4" title="Language tests">
            {pad(r.languages).map((l, i) => (
              <div key={i} className="mb-2">
                <div className="grid grid-cols-5 gap-2">
                  <input name={`lang.${i}.test`} defaultValue={l?.test} placeholder="ielts_academic" className={inputCls} aria-label="Test" />
                  <input name={`lang.${i}.minOverall`} defaultValue={l?.minOverall} placeholder="Overall" className={inputCls} aria-label="Minimum overall" />
                  <input name={`lang.${i}.minSubscore`} defaultValue={l?.minSubscore} placeholder="Subscore" className={inputCls} aria-label="Minimum subscore" />
                  <input name={`lang.${i}.exemptions`} defaultValue={l?.exemptions.join(", ")} placeholder="Exemptions" className={inputCls} aria-label="Exemptions" />
                  <label className="flex items-center gap-1 text-sm"><input type="checkbox" name={`lang.${i}.mandatory`} defaultChecked={l?.mandatory ?? true} />Mandatory</label>
                </div>
                <Src name={`lang.${i}`} p={l?.provenance} />
              </div>
            ))}
          </Card>
          <Card className="mb-4" title="Prerequisite credits">
            {pad(r.prerequisites).map((l, i) => (
              <div key={i} className="mb-2">
                <div className="grid grid-cols-3 gap-2">
                  <input name={`pre.${i}.subject`} defaultValue={l?.subject} placeholder="Subject" className={inputCls} aria-label="Subject" />
                  <input name={`pre.${i}.minCredits`} defaultValue={l?.minCredits} placeholder="ECTS" className={inputCls} aria-label="Minimum credits" />
                  <label className="flex items-center gap-1 text-sm"><input type="checkbox" name={`pre.${i}.mandatory`} defaultChecked={l?.mandatory ?? true} />Mandatory</label>
                </div>
                <Src name={`pre.${i}`} p={l?.provenance} />
              </div>
            ))}
          </Card>
          <Card className="mb-4" title="Documents (limits and AI-assistance rules)">
            {pad(r.documents).map((l, i) => (
              <div key={i} className="mb-2">
                <div className="grid grid-cols-6 gap-2">
                  <input name={`doc.${i}.type`} defaultValue={l?.type} placeholder="sop" className={inputCls} aria-label="Document type" />
                  <input name={`doc.${i}.wordLimit`} defaultValue={l?.wordLimit} placeholder="Words" className={inputCls} aria-label="Word limit" />
                  <input name={`doc.${i}.pageLimit`} defaultValue={l?.pageLimit} placeholder="Pages" className={inputCls} aria-label="Page limit" />
                  <input name={`doc.${i}.templateUrl`} defaultValue={l?.templateUrl} placeholder="Template URL" className={inputCls} aria-label="Template URL" />
                  <select name={`doc.${i}.ai`} defaultValue={l?.aiAssistance ?? "unspecified"} className={inputCls} aria-label="AI assistance">{["allowed", "restricted", "forbidden", "unspecified"].map((s) => <option key={s}>{s}</option>)}</select>
                  <label className="flex items-center gap-1 text-sm"><input type="checkbox" name={`doc.${i}.required`} defaultChecked={l?.required ?? true} />Required</label>
                </div>
                <Src name={`doc.${i}`} p={l?.provenance} />
              </div>
            ))}
          </Card>
          <Card className="mb-4" title="Other">
            <div className="grid grid-cols-3 gap-3">
              <Labeled label="Work experience (years)"><input name="workExperienceYearsMin" defaultValue={r.workExperienceYearsMin} className={inputCls} /></Labeled>
              <Labeled label="Selection criteria (comma)"><input name="selectionCriteria" defaultValue={r.selectionCriteria.join(", ")} className={inputCls} /></Labeled>
              <Labeled label="Other notes (shown, never used for the verdict)"><input name="otherNotes" defaultValue={r.otherNotes.join(", ")} className={inputCls} /></Labeled>
            </div>
          </Card>
          <Labeled label="Reason / note"><input name="reason" className={inputCls} /></Labeled>
          <div className="flex gap-2">
            <SubmitButton name="mode" value="draft" className={btn}>Save draft</SubmitButton>
            <SubmitButton name="mode" value="submit" className={btnPrimary}>Submit for review</SubmitButton>
          </div>
        </fieldset>
      </Form>
      {canPublish && e.reviewStatus === "in_review" && (
        <Card className="mb-4" title="Review">
          <p className="mb-2 text-sm">Submitted by {submission.submittedBy ?? "unknown"}. A different person must approve. Publishing is always a manual action.</p>
          <div className="flex flex-wrap gap-2">
            <Form action={publishEdition} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><input name="reason" className={`${inputCls} max-w-xs`} placeholder="Note" aria-label="Note" /><SubmitButton className={btnPrimary}>Approve and publish</SubmitButton></Form>
            <Form action={sendBackEdition} className="flex gap-2"><input type="hidden" name="id" value={e.id} /><input name="reason" className={`${inputCls} max-w-xs`} placeholder="Reason to send back" aria-label="Reason to send back" /><SubmitButton className={btn}>Send back</SubmitButton></Form></div>
        </Card>
      )}
    </div>
  );
}
