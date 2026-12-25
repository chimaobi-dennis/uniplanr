import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { getIngestion } from "@/modules/ingestion";
import { P } from "../catalog/_lib/permissions";
import { listEditionViews, listPeriods } from "../catalog/_lib/repo";
import { startIngestion } from "./actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, Notice, PageHeader, Table, btn, btnPrimary, inputCls, one, type SP } from "../../_ui";

export default async function IngestionPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, pending, views, periods, runs] = await Promise.all([guardPage(P.ingestionRead), searchParams, getIngestion().listReviewItems({ status: "pending" }, { limit: 200 }), listEditionViews(), listPeriods(), getIngestion().listJobs()]);
  const run = one(q.run) ? runs.jobs.find((j) => j.id === one(q.run)) : undefined;
  const recent = [...runs.jobs].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? "")).slice(0, 20);
  const eds = views.map((v) => v.edition);
  const broken = eds.filter((e) => e.portal.linkHealth === "broken").length;
  const byKind = pending.items.reduce<Record<string, number>>((m, i) => ((m[i.kind] = (m[i.kind] ?? 0) + 1), m), {});
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Ingestion" desc="Sources, runs, failures, costs and link health." actions={<Link className={btnPrimary} href="/admin/ingestion/review">Review queue ({pending.items.length})</Link>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {run && (
        <Card className="mb-4" title={`Run result: ${run.kind.replace("_", " ")}`}>
          <p className="mb-2 text-sm">{run.status === "queued" ? "Queued: waiting for a background worker." : `${run.counts?.extracted ?? 0} of ${run.counts?.fetched ?? 0} understood, ${run.counts?.queued ?? 0} queued for review, ${run.counts?.failed ?? 0} skipped.`}</p>
          {run.notes && run.notes.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-ink-soft">{run.notes.map((n, k) => <li key={k}>{n}</li>)}</ul>}
          <Link className="underline" href={`/admin/ingestion/review?job=${run.id}`}>Review the items from this run</Link>
        </Card>
      )}
      <div className="mb-4 grid grid-cols-4 gap-3">
        {[["Pending review", pending.items.length], ["With anomalies", pending.items.filter((i) => i.anomalies.length).length], ["Broken portal links", broken], ["Source changed", byKind.source_changed ?? 0]].map(([l, n]) => (
          <div key={l as string} className="rounded border border-black/10 p-3"><div className="text-2xl font-semibold">{n}</div><div className="text-xs text-muted">{l}</div></div>
        ))}
      </div>
      <Card className="mb-4" title="Start a run (cost preview and per-run cap enforced)">
        <Form action={startIngestion} className="grid grid-cols-3 gap-3">
          <Labeled label="Source"><select name="kind" className={inputCls}><option value="portal_listing">Portal listing</option><option value="university_page">University page</option><option value="csv">CSV / JSON</option></select></Labeled>
          <Labeled label="URL (required for a portal or university page)"><input name="url" type="url" className={inputCls} placeholder="https://" /></Labeled>
          <Labeled label="Period"><select name="admissionPeriodId" className={inputCls}>{periods.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Labeled>
          <Labeled label="Pages to fetch (estimate)"><input name="pages" type="number" defaultValue={10} className={inputCls} /></Labeled>
          <Labeled label="Cost cap (USD)"><input name="capUsd" type="number" defaultValue={25} className={inputCls} /></Labeled>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <div className="col-span-3"><Labeled label="Pasted content (required for CSV / JSON)"><textarea name="content" rows={3} className={inputCls} /></Labeled></div>
          <SubmitButton className={btnPrimary}>Start run</SubmitButton>
          <Link className={btn} href="/admin/ingestion/manual">Manual paste / upload fallback</Link>
        </Form>
      </Card>
      <Card className="mb-4" title="Recent runs">
        {recent.length === 0 ? <p className="text-sm text-muted">No runs yet.</p> : (
          <Table head={["Started", "Source", "Status", "Fetched", "Extracted", "For review", "Failed", "Cost (USD)"]}>
            {recent.map((j) => (
              <tr key={j.id}>
                <td className="px-2 py-2 text-xs">{j.startedAt ? j.startedAt.slice(0, 16).replace("T", " ") : "-"}</td>
                <td className="px-2 py-2">{j.kind}{j.sourceUrl ? <span className="block max-w-[16rem] truncate text-xs text-muted">{j.sourceUrl}</span> : null}</td>
                <td className="px-2 py-2">{j.status === "queued" ? "Queued (waiting for a worker)" : j.status.replace("_", " ")}</td>
                <td className="px-2 py-2">{j.counts?.fetched ?? 0}</td><td className="px-2 py-2">{j.counts?.extracted ?? 0}</td><td className="px-2 py-2">{j.counts?.queued ?? 0}</td><td className="px-2 py-2">{j.counts?.failed ?? 0}</td>
                <td className="px-2 py-2">{((j.estimatedCostMicroUsd ?? 0) / 1e6).toFixed(2)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card className="mb-4" title="Queue by kind"><Table head={["Kind", "Items"]}>{Object.entries(byKind).map(([k, n]) => <tr key={k}><td className="px-2 py-2"><Link className="underline" href={`/admin/ingestion/review?kind=${k}`}>{k}</Link></td><td className="px-2 py-2">{n}</td></tr>)}</Table></Card>
    </div>
  );
}
