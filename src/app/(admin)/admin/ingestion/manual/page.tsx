import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { startIngestion } from "../actions";
import { Card, Field, PageHeader, btnPrimary, input } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ManualPage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage(P.ingestionRun);
  return (
    <main className="mx-auto max-w-3xl p-4">
      <PageHeader title="Manual paste / upload" sub="When the portal listing cannot be crawled, paste its HTML or JSON. It goes through the same parser and review queue." />
      <Card>
        <Form action={startIngestion} className="space-y-3">
          <input type="hidden" name="kind" value="manual_html" />
          <Field label="Listing HTML or JSON"><textarea name="content" rows={12} required className={`${input} font-mono`} /></Field>
          <Field label="Reason"><input name="reason" className={input} /></Field>
          <SubmitButton className={btnPrimary}>Parse and queue for review</SubmitButton>
        </Form>
      </Card>
    </main>
  );
}
