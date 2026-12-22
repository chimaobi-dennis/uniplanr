import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { guardPage } from "@/modules/admin";
import { getIngestion } from "@/modules/ingestion";
import { P } from "../../../catalog/_lib/permissions";
import { decideItem } from "../../actions";
import { Badge, Card, Flash, PageHeader, btn, btnPrimary, input, sp1, type SP } from "../../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ReviewItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, { id }, q, { items }] = await Promise.all([guardPage(P.ingestionRead), params, searchParams, getIngestion().listReviewItems({}, { limit: 200 })]);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  const show = (v: unknown) => (v === undefined ? "-" : typeof v === "string" ? v : JSON.stringify(v));
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title={item.subject.label} sub={`${item.kind} · job ${item.jobId}`} actions={<Badge>{item.status}</Badge>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      {item.summary && <p className="mb-3 text-sm">{item.summary}</p>}
      {item.anomalies.length > 0 && <p className="mb-3 text-sm text-red-800">Anomalies: {item.anomalies.join(", ")}. This row cannot be bulk-accepted.</p>}
      <Card title="Diff against the published edition">
        <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-neutral-500"><th>Field</th><th>Published</th><th>Extracted</th><th></th></tr></thead>
          <tbody>{item.diffs.map((d) => <tr key={d.path} className="border-t border-neutral-200"><td className="py-1 font-mono">{d.path}</td><td className="py-1">{show(d.before)}</td><td className="py-1">{show(d.after)}</td><td>{d.expected && <Badge tone="good">expected</Badge>}</td></tr>)}</tbody></table>
        {item.diffs.length === 0 && <p className="text-sm text-neutral-600">No field diffs (new record).</p>}
      </Card>
      <div className="grid grid-cols-2 gap-4">
        <Card title="Source (with quotes)">
          {item.evidence.length === 0 && <p className="text-sm text-neutral-600">No source attached: do not approve without one.</p>}
          {item.evidence.map((e, k) => <blockquote key={k} className="mb-2 border-l-4 border-neutral-300 pl-3 text-sm"><a className="underline" href={e.url} target="_blank" rel="noreferrer noopener">{e.url}</a>{e.page ? ` p.${e.page}` : ""}<p>{e.quote}</p></blockquote>)}
        </Card>
        <Card title="Extracted values (edit field-level before accepting)">
          <Form action={decideItem} className="space-y-2">
            <input type="hidden" name="itemId" value={item.id} />
            <textarea name="proposed" rows={10} defaultValue={JSON.stringify(item.proposed, null, 2)} className={`${input} font-mono text-xs`} aria-label="Proposed values (JSON)" />
            <input name="why" className={input} placeholder="Reason (needed to reject)" aria-label="Reason" />
            <div className="flex gap-2">
              <SubmitButton name="decision" value="approve" className={btnPrimary}>Accept</SubmitButton>
              <SubmitButton name="decision" value="edit" className={btn}>Save my edits</SubmitButton>
              <SubmitButton name="decision" value="reject" className={btn}>Reject</SubmitButton>
            </div>
            <p className="text-xs text-neutral-600">Accepting records the decision. The edition is published separately by a manager.</p>
          </Form>
        </Card>
      </div>
    </main>
  );
}
