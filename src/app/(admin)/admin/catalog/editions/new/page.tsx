import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../_lib/permissions";
import { listPeriods, listPrograms } from "../../_lib/repo";
import { createEdition } from "../../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, Notice, PageHeader, btnPrimary, inputCls, one, type SP } from "../../../../_ui";

export default async function NewEditionPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, programs, periods] = await Promise.all([guardPage(P.catalogSubmit), searchParams, listPrograms(), listPeriods()]);
  return (
    <div className="mx-auto max-w-3xl p-4">
      <PageHeader title="New edition" desc="Creates a blank draft. Fill in requirements, then submit for review; publishing is a separate, manual step." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Card className="mb-4" title="Programme and admission period">
        <Form action={createEdition} className="grid grid-cols-2 gap-3">
          <Labeled label="Programme"><select name="programId" required className={inputCls} defaultValue={one(q.programId) ?? ""}><option value="" disabled>Choose…</option>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Labeled>
          <Labeled label="Admission period"><select name="admissionPeriodId" required className={inputCls} defaultValue=""><option value="" disabled>Choose…</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.portalPeriodCode})</option>)}</select></Labeled>
          <Labeled label="Programme code (this round)"><input name="programCode" required className={inputCls} /></Labeled>
          <Labeled label="Application deadline (optional)"><input type="datetime-local" name="applicationDeadline" className={inputCls} /></Labeled>
          <Labeled label="Deadline time zone"><input name="tz" defaultValue="Europe/Stockholm" className={inputCls} /></Labeled>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <div className="col-span-2"><SubmitButton className={btnPrimary}>Create draft edition</SubmitButton></div>
        </Form>
        {(programs.length === 0 || periods.length === 0) && <p className="mt-3 text-sm text-muted">You need at least one programme and one admission period first (see Programmes and Periods).</p>}
      </Card>
    </div>
  );
}
