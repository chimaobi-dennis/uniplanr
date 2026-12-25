import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { runImport } from "../actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Notice, PageHeader, btn, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function ImportPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.catalogEdit), searchParams]);
  return (
    <div className="mx-auto max-w-4xl p-4">
      <PageHeader title="Import corrections / export" desc="Imports are validated first (dry run). Applying writes drafts only, never published data." actions={<><Link className={btn} href="/admin/catalog/export?format=csv">Export CSV</Link><Link className={btn} href="/admin/catalog/export?format=json">Export JSON</Link></>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {q.valid !== undefined && (
        <Card className="mb-4" title="Dry-run report"><p className="text-sm">{one(q.valid)} valid, {one(q.invalid)} with errors.</p>{one(q.errors) && <pre className="mt-2 whitespace-pre-wrap text-xs text-red-800">{one(q.errors)}</pre>}</Card>
      )}
      <Form action={runImport} className="space-y-3">
        <select name="format" className={`${inputCls} max-w-[8rem]`} aria-label="Format"><option>csv</option><option>json</option></select>
        <textarea name="text" rows={10} required className={`${inputCls} font-mono`} aria-label="Data" placeholder={"id,programCode,deadlines.application.at\ned_ds_ht2027,NT-DS-28,2028-01-15T23:59:00+01:00"} />
        <input name="reason" className={inputCls} placeholder="Reason" aria-label="Reason" />
        <div className="flex gap-2"><SubmitButton className={btn}>Dry run</SubmitButton><SubmitButton name="apply" value="1" className={btnPrimary}>Apply valid file as drafts</SubmitButton></div>
      </Form>
    </div>
  );
}
