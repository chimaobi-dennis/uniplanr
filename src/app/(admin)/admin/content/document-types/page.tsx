import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { getContentStore } from "@/modules/catalog";
import { saveDocumentType, saveWritingTemplate } from "../actions";
import { Card, Field, Flash, PageHeader, Table, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function DocTypesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.contentEdit), searchParams]);
  const [docTypes, templates] = await Promise.all([getContentStore().listDocumentTypes(), getContentStore().listWritingTemplates()]);
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Document types and writing templates" sub="Types feed the step builder checklist and the writing space." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Table head={["Key", "Label", "Words", "Pages", "AI"]}>{docTypes.map((d) => <tr key={d.key}><td className="px-2 py-2 font-mono">{d.key}</td><td className="px-2 py-2">{d.label}</td><td className="px-2 py-2">{d.wordLimit ?? "-"}</td><td className="px-2 py-2">{d.pageLimit ?? "-"}</td><td className="px-2 py-2">{d.aiAssistance}</td></tr>)}</Table>
      <Card title="Add or update a document type">
        <Form action={saveDocumentType} className="grid grid-cols-3 gap-3">
          <Field label="Key"><input name="key" required className={input} /></Field><Field label="Label"><input name="label" required className={input} /></Field>
          <Field label="AI assistance"><select name="aiAssistance" className={input}><option>allowed</option><option>forbidden</option><option>unspecified</option></select></Field>
          <Field label="Word limit"><input name="wordLimit" type="number" className={input} /></Field><Field label="Page limit"><input name="pageLimit" type="number" className={input} /></Field>
          <Field label="Template URL"><input name="template" className={input} /></Field><Field label="Reason"><input name="reason" className={input} /></Field><SubmitButton className={btnPrimary}>Save</SubmitButton>
        </Form>
      </Card>
      <Card title={`Writing templates (${templates.length})`}>
        <Form action={saveWritingTemplate} className="grid grid-cols-2 gap-3">
          <Field label="Key"><input name="key" required className={input} /></Field><Field label="Title"><input name="title" required className={input} /></Field>
          <Field label="Document type"><select name="documentType" className={input}>{docTypes.map((d) => <option key={d.key}>{d.key}</option>)}</select></Field><Field label="Reason"><input name="reason" className={input} /></Field>
          <div className="col-span-2"><Field label="Template body"><textarea name="body" rows={6} required className={input} /></Field></div><SubmitButton className={btnPrimary}>Save template</SubmitButton>
        </Form>
      </Card>
    </main>
  );
}
