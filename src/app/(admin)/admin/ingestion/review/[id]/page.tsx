import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { guardPage } from "@/modules/admin";
import { getIngestion } from "@/modules/ingestion";
import { getGuides } from "@/modules/guides";
import { planFromProposal } from "../../../steps/_lib/scholarship-plan";
import { P } from "../../../catalog/_lib/permissions";
import { decideItem } from "../../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Notice, PageHeader, btn, btnPrimary, inputCls, one, type SP } from "../../../../_ui";

export default async function ReviewItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, { id }, q, { items }] = await Promise.all([guardPage(P.ingestionRead), params, searchParams, getIngestion().listReviewItems({}, { limit: 200 })]);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  const guides = getGuides();
  const plan = planFromProposal({ kind: item.kind, subjectType: item.subject.type, subjectLabel: item.subject.label, proposed: item.proposed, evidence: item.evidence, templates: await guides.listTemplates({ trackKey: "scholarships" }), tracks: await guides.listTracks() });
  const show = (v: unknown) => (v === undefined ? "-" : typeof v === "string" ? v : JSON.stringify(v));
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title={item.subject.label} desc={`${item.kind} · job ${item.jobId}`} actions={<Badge>{item.status}</Badge>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {item.summary && <p className="mb-3 text-sm">{item.summary}</p>}
      {item.anomalies.length > 0 && <p className="mb-3 text-sm text-red-800">Anomalies: {item.anomalies.join(", ")}. This row cannot be bulk-accepted.</p>}
      <Card className="mb-4" title="Diff against the published edition">
        <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-muted"><th>Field</th><th>Published</th><th>Extracted</th><th></th></tr></thead>
          <tbody>{item.diffs.map((d) => <tr key={d.path} className="border-t border-black/10"><td className="py-1 font-mono">{d.path}</td><td className="py-1">{show(d.before)}</td><td className="py-1">{show(d.after)}</td><td>{d.expected && <Badge tone="green">expected</Badge>}</td></tr>)}</tbody></table>
        {item.diffs.length === 0 && <p className="text-sm text-muted">No field diffs (new record).</p>}
      </Card>
      {plan && (
        <Card className="mb-4" title="If you approve: the student plan this scholarship produces">
          {plan.gaps.length > 0 ? <ul className="mb-2 list-disc pl-5 text-sm text-red-800" role="alert">{plan.gaps.map((g) => <li key={g.code}>{g.message}</li>)}</ul> : <p className="mb-2 text-sm text-emerald-800">No gaps: deadline, documents, apply link and source are all present.</p>}
          {plan.rows.length === 0 ? <p className="text-sm text-ink-soft">No steps would be generated, so students who add this scholarship get an empty plan.</p> : (
            <ol className="space-y-1 text-sm">{plan.rows.map((r, n) => <li key={r.step.instanceKey} className="flex items-center gap-2"><span className="w-6 text-muted">{n + 1}</span><span className="flex-1">{r.step.template.title}</span><Badge tone={r.source === "generated" ? "gray" : "amber"}>{r.tag}</Badge></li>)}</ol>
          )}
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Card className="mb-4" title="Source (with quotes)">
          {item.evidence.length === 0 && <p className="text-sm text-muted">No source attached: do not approve without one.</p>}
          {item.evidence.map((e, k) => <blockquote key={k} className="mb-2 border-l-4 border-black/15 pl-3 text-sm"><a className="underline" href={e.url} target="_blank" rel="noreferrer noopener">{e.url}</a>{e.page ? ` p.${e.page}` : ""}<p>{e.quote}</p></blockquote>)}
        </Card>
        <Card className="mb-4" title="Extracted values (edit field-level before accepting)">
          <Form action={decideItem} className="space-y-2">
            <input type="hidden" name="itemId" value={item.id} />
            <textarea name="proposed" rows={10} defaultValue={JSON.stringify(item.proposed, null, 2)} className={`${inputCls} font-mono text-xs`} aria-label="Proposed values (JSON)" />
            <input name="why" className={inputCls} placeholder="Reason (needed to reject)" aria-label="Reason" />
            <div className="flex gap-2">
              <SubmitButton name="decision" value="approve" className={btnPrimary}>Accept</SubmitButton>
              <SubmitButton name="decision" value="edit" className={btn}>Save my edits</SubmitButton>
              <SubmitButton name="decision" value="reject" className={btn}>Reject</SubmitButton>
            </div>
            <p className="text-xs text-muted">Accepting records the decision. The edition is published separately by a manager.</p>
          </Form>
        </Card>
      </div>
    </div>
  );
}
