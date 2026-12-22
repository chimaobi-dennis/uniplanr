import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { startIngestion } from "../actions";
import { PasteBox } from "../paste-box";
import { Card, Field, PageHeader, btnPrimary, input } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ManualPage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage(P.ingestionRun);
  return (
    <main className="mx-auto max-w-3xl p-4">
      <PageHeader title="Manual paste / upload" sub="When the portal listing cannot be crawled, paste its HTML, or paste CSV / JSON rows (name, university, code, credits, language, fields, tuition, deadline, url). Programmes without a code yet are kept. Everything is matched against the catalogue and goes through the same review queue." />
      <Card>
        <Form action={startIngestion} className="space-y-3">
          <input type="hidden" name="kind" value="manual_html" />
          <Field label="Listing HTML, CSV or JSON"><PasteBox required className={`${input} font-mono`} /></Field>
          <Field label="Reason"><input name="reason" className={input} /></Field>
          <SubmitButton className={btnPrimary}>Parse and queue for review</SubmitButton>
        </Form>
      </Card>
    </main>
  );
}
