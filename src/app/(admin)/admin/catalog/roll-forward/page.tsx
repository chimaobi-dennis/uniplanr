import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { previewCost } from "../_lib/rollforward";
import { listEditionViews, listPeriods, listUniversities } from "../_lib/repo";
import { prepareRollForward } from "../actions";
import Link from "next/link";
import { Card, Field, Flash, PageHeader, btnPrimary, input, sp1, type SP } from "../_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function RollForwardPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, periods, views, unis] = await Promise.all([guardPage(P.rollforward), searchParams, listPeriods(), listEditionViews(), listUniversities()]);
  const published = views.filter((v) => v.edition.reviewStatus === "published").length;
  const cap = Number(sp1(q.cap) ?? 25) * 1e6;
  const cost = previewCost({ programmes: published, unchanged: 0, perItemMicroUsd: 15_000, capMicroUsd: cap });
  return (
    <main className="mx-auto max-w-4xl p-4">
      <PageHeader title="Roll-forward: prepare the next intake" sub="Clone, re-ingest, match, review diffs, publish. Nothing is overwritten and AI never publishes." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      {sp1(q.created) && <p className="mb-3 rounded bg-green-50 px-3 py-2 text-sm text-green-800">{sp1(q.created)} draft editions created. Continue with the review queue.</p>}
      <ol className="mb-4 list-decimal pl-5 text-sm text-neutral-700">
        <li>Clone published editions to drafts (time-sensitive fields flagged <em>needs verification</em>)</li>
        <li>Re-ingest the portal listing and programme pages (<Link className="underline" href="/admin/ingestion">Ingestion</Link>)</li>
        <li>Match by identity; resolve the match-or-create queue and discontinued flags</li>
        <li>Review per-programme diffs; bulk-accept only expected-change rows (<Link className="underline" href="/admin/ingestion/review?kind=edition_diff">review queue</Link>)</li>
        <li>Publish each edition (manual approval)</li>
      </ol>
      <Card title="Step 1: prepare drafts">
        <Form action={prepareRollForward} className="grid grid-cols-2 gap-3">
          <Field label="Target admission period"><select name="admissionPeriodId" className={input}>{periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.portalPeriodCode})</option>)}</select></Field>
          <Field label="University (optional)"><select name="universityId" className={input}><option value="">All</option>{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
          <Field label="Per-run cost cap (USD)"><input name="capUsd" type="number" defaultValue={25} step="1" className={input} /></Field>
          <Field label="Reason"><input name="reason" required minLength={5} className={input} /></Field>
          <p className="col-span-2 text-sm">Cost preview for re-ingest: about ${(cost.estimatedMicroUsd / 1e6).toFixed(2)} for {cost.itemsToExtract} pages (cap ${(cap / 1e6).toFixed(0)}), unchanged pages are skipped. {cost.withinCap ? "Within cap." : <strong className="text-red-700">Over the cap: the run will refuse to start.</strong>}</p>
          <SubmitButton className={btnPrimary}>Create drafts</SubmitButton>
        </Form>
      </Card>
    </main>
  );
}
