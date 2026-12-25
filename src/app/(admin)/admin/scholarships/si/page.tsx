import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { listScholarships } from "../../catalog/_lib/repo";
import { runSi } from "../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, Notice, PageHeader, btn, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function SiWizard({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.scholarshipsPublish), searchParams]);
  const eds = (await listScholarships()).flatMap((l) => l.editions);
  return (
    <div className="mx-auto max-w-4xl p-4">
      <PageHeader title="SI scholarship cycle" desc="PDF rows → match to editions → diff vs last year → publish links. Unmatched rows are queued, never dropped." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {one(q.total) && <Card className="mb-4" title="Dry-run result"><p className="text-sm">{one(q.total)} rows: {one(q.matched)} matched, {one(q.queued)} need a decision (ambiguous or not in the catalogue). Versus last year: {one(q.added)} added, {one(q.removed)} dropped from the list.</p></Card>}
      <Form action={runSi} className="space-y-3">
        <Labeled label="SI scholarship edition"><select name="scholarshipEditionId" className={inputCls}>{eds.map((e) => <option key={e.id} value={e.id}>{e.id} (cycle {e.cycle})</option>)}</select></Labeled>
        <Labeled label="PDF URL (stored with its hash as the source)"><input name="pdfUrl" type="url" required className={inputCls} /></Labeled>
        <Labeled label="Parsed rows (CSV: university,programme,code,credits,page)" hint="Rows come from the deterministic PDF parser; paste or edit them here."><textarea name="rows" rows={8} required className={`${inputCls} font-mono`} /></Labeled>
        <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
        <div className="flex gap-2"><SubmitButton className={btn}>Dry run</SubmitButton><SubmitButton name="publish" value="1" className={btnPrimary}>Publish links (only when no row is queued)</SubmitButton></div>
      </Form>
    </div>
  );
}
