import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { previewCost } from "../_lib/rollforward";
import { listEditionViews, listPeriods, listUniversities } from "../_lib/repo";
import { prepareRollForward } from "../actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, Notice, PageHeader, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function RollForwardPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, periods, views, unis] = await Promise.all([guardPage(P.rollforward), searchParams, listPeriods(), listEditionViews(), listUniversities()]);
  const published = views.filter((v) => v.edition.reviewStatus === "published").length;
  const cap = Number(one(q.cap) ?? 25) * 1e6;
  const cost = previewCost({ programmes: published, unchanged: 0, perItemMicroUsd: 15_000, capMicroUsd: cap });
  return (
    <div className="mx-auto max-w-4xl p-4">
      <PageHeader title="Roll-forward: prepare the next intake" desc="Clone, re-ingest, match, review diffs, publish. Nothing is overwritten and AI never publishes." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {one(q.created) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{one(q.created)} draft editions created. Continue with the review queue.</p>}
      <ol className="mb-4 list-decimal pl-5 text-sm text-ink-soft">
        <li>Clone published editions to drafts (time-sensitive fields flagged <em>needs verification</em>)</li>
        <li>Re-ingest the portal listing and programme pages (<Link className="underline" href="/admin/ingestion">Ingestion</Link>)</li>
        <li>Match by identity; resolve the match-or-create queue and discontinued flags</li>
        <li>Review per-programme diffs; bulk-accept only expected-change rows (<Link className="underline" href="/admin/ingestion/review?kind=edition_diff">review queue</Link>)</li>
        <li>Publish each edition (manual approval)</li>
      </ol>
      <Card className="mb-4" title="Step 1: prepare drafts">
        <Form action={prepareRollForward} className="grid grid-cols-2 gap-3">
          <Labeled label="Target admission period"><select name="admissionPeriodId" className={inputCls}>{periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.portalPeriodCode})</option>)}</select></Labeled>
          <Labeled label="University (optional)"><select name="universityId" className={inputCls}><option value="">All</option>{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Labeled>
          <Labeled label="Per-run cost cap (USD)"><input name="capUsd" type="number" defaultValue={25} step="1" className={inputCls} /></Labeled>
          <Labeled label="Reason"><input name="reason" required minLength={5} className={inputCls} /></Labeled>
          <p className="col-span-2 text-sm">Cost preview for re-ingest: about ${(cost.estimatedMicroUsd / 1e6).toFixed(2)} for {cost.itemsToExtract} pages (cap ${(cap / 1e6).toFixed(0)}), unchanged pages are skipped. {cost.withinCap ? "Within cap." : <strong className="text-red-700">Over the cap: the run will refuse to start.</strong>}</p>
          <SubmitButton className={btnPrimary}>Create drafts</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
