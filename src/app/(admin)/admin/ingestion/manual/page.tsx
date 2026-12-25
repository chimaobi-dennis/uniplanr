import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { startIngestion } from "../actions";
import { PasteBox } from "../paste-box";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, PageHeader, btnPrimary, inputCls } from "../../../_ui";

export default async function ManualPage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage(P.ingestionRun);
  return (
    <div className="mx-auto max-w-3xl p-4">
      <PageHeader title="Manual paste / upload" desc="When the portal listing cannot be crawled, paste its HTML, or paste CSV / JSON rows (name, university, code, credits, language, fields, tuition, deadline, url). Programmes without a code yet are kept. Everything is matched against the catalogue and goes through the same review queue." />
      <Card className="mb-4">
        <Form action={startIngestion} className="space-y-3">
          <input type="hidden" name="kind" value="manual_html" />
          <Labeled label="Listing HTML, CSV or JSON"><PasteBox required className={`${inputCls} font-mono`} /></Labeled>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <SubmitButton className={btnPrimary}>Parse and queue for review</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
