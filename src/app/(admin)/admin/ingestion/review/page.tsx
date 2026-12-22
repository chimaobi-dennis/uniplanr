import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { getIngestion } from "@/modules/ingestion";
import { P } from "../../catalog/_lib/permissions";
import { isExpectedOnly } from "../../catalog/_lib/rollforward";
import { bulkAccept } from "../actions";
import Link from "next/link";
import { Badge, Flash, PageHeader, Table, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ReviewQueue({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.ingestionRead), searchParams]);
  const kind = sp1(q.kind) as never;
  const jobId = sp1(q.job);
  const { items } = await getIngestion().listReviewItems({ status: "pending", ...(kind ? { kind } : {}), ...(jobId ? { jobId } : {}) }, { limit: 200 });
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title="Review queue" sub={`${items.length} pending`} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      {sp1(q.accepted) && <p className="mb-3 rounded bg-green-50 px-3 py-2 text-sm">Accepted {sp1(q.accepted)}; {sp1(q.refused)} kept for manual review (changes beyond expected, or anomaly flags).</p>}
      <Form action={bulkAccept} className="mb-3 flex items-end gap-2">
        <input name="reason" required minLength={5} placeholder="Reason" className={`${input} max-w-xs`} aria-label="Reason" />
        <SubmitButton className={btnPrimary}>Bulk-accept expected changes</SubmitButton>
        <span className="text-xs text-neutral-600">Only new code / dates shifted by a year. Any anomaly flag blocks bulk accept. Accepting does not publish.</span>
      </Form>
      <Table head={["Subject", "Kind", "Summary", "Flags", ""]}>
        {items.map((i) => (
          <tr key={i.id}>
            <td className="px-2 py-2">{i.subject.label}</td><td className="px-2 py-2">{i.kind}</td>
            <td className="px-2 py-2">{i.summary ?? `${i.diffs.length} field changes`}</td>
            <td className="px-2 py-2 space-x-1">{i.anomalies.map((a) => <Badge key={a} tone="bad">{a}</Badge>)}{isExpectedOnly(i) && <Badge tone="good">expected</Badge>}</td>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/ingestion/review/${i.id}`}>Open</Link></td>
          </tr>
        ))}
      </Table>
    </main>
  );
}
