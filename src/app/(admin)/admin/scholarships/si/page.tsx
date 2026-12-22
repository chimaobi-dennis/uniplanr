import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { listScholarships } from "../../catalog/_lib/repo";
import { runSi } from "../actions";
import { Card, Field, Flash, PageHeader, btn, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function SiWizard({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.scholarshipsPublish), searchParams]);
  const eds = (await listScholarships()).flatMap((l) => l.editions);
  return (
    <main className="mx-auto max-w-4xl p-4">
      <PageHeader title="SI scholarship cycle" sub="PDF rows → match to editions → diff vs last year → publish links. Unmatched rows are queued, never dropped." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      {sp1(q.total) && <Card title="Dry-run result"><p className="text-sm">{sp1(q.total)} rows: {sp1(q.matched)} matched, {sp1(q.queued)} need a decision (ambiguous or not in the catalogue). Versus last year: {sp1(q.added)} added, {sp1(q.removed)} dropped from the list.</p></Card>}
      <Form action={runSi} className="space-y-3">
        <Field label="SI scholarship edition"><select name="scholarshipEditionId" className={input}>{eds.map((e) => <option key={e.id} value={e.id}>{e.id} (cycle {e.cycle})</option>)}</select></Field>
        <Field label="PDF URL (stored with its hash as the source)"><input name="pdfUrl" type="url" required className={input} /></Field>
        <Field label="Parsed rows (CSV: university,programme,code,credits,page)" hint="Rows come from the deterministic PDF parser; paste or edit them here."><textarea name="rows" rows={8} required className={`${input} font-mono`} /></Field>
        <Field label="Reason"><input name="reason" className={input} /></Field>
        <div className="flex gap-2"><SubmitButton className={btn}>Dry run</SubmitButton><SubmitButton name="publish" value="1" className={btnPrimary}>Publish links (only when no row is queued)</SubmitButton></div>
      </Form>
    </main>
  );
}
