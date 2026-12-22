import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../_lib/permissions";
import { listPeriods, listPrograms } from "../../_lib/repo";
import { createEdition } from "../../actions";
import { Card, Field, Flash, PageHeader, btnPrimary, input, sp1, type SP } from "../../_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function NewEditionPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, programs, periods] = await Promise.all([guardPage(P.catalogSubmit), searchParams, listPrograms(), listPeriods()]);
  return (
    <main className="mx-auto max-w-3xl p-4">
      <PageHeader title="New edition" sub="Creates a blank draft. Fill in requirements, then submit for review; publishing is a separate, manual step." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Card title="Programme and admission period">
        <Form action={createEdition} className="grid grid-cols-2 gap-3">
          <Field label="Programme"><select name="programId" required className={input} defaultValue={sp1(q.programId) ?? ""}><option value="" disabled>Choose…</option>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Admission period"><select name="admissionPeriodId" required className={input} defaultValue=""><option value="" disabled>Choose…</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.portalPeriodCode})</option>)}</select></Field>
          <Field label="Programme code (this round)"><input name="programCode" required className={input} /></Field>
          <Field label="Application deadline (optional)"><input type="datetime-local" name="applicationDeadline" className={input} /></Field>
          <Field label="Deadline time zone"><input name="tz" defaultValue="Europe/Stockholm" className={input} /></Field>
          <Field label="Reason"><input name="reason" className={input} /></Field>
          <div className="col-span-2"><SubmitButton className={btnPrimary}>Create draft edition</SubmitButton></div>
        </Form>
        {(programs.length === 0 || periods.length === 0) && <p className="mt-3 text-sm text-neutral-600">You need at least one programme and one admission period first (see Programmes and Periods).</p>}
      </Card>
    </main>
  );
}
