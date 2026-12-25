import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { getContentStore } from "@/modules/catalog";
import { saveDocumentType, saveWritingTemplate } from "../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, Labeled, Notice, PageHeader, Table, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function DocTypesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.contentEdit), searchParams]);
  const [docTypes, templates] = await Promise.all([getContentStore().listDocumentTypes(), getContentStore().listWritingTemplates()]);
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Document types and writing templates" desc="Types feed the step builder checklist and the writing space." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Table head={["Key", "Label", "Words", "Pages", "AI"]}>{docTypes.map((d) => <tr key={d.key}><td className="px-2 py-2 font-mono">{d.key}</td><td className="px-2 py-2">{d.label}</td><td className="px-2 py-2">{d.wordLimit ?? "-"}</td><td className="px-2 py-2">{d.pageLimit ?? "-"}</td><td className="px-2 py-2">{d.aiAssistance}</td></tr>)}</Table>
      <Card className="mb-4" title="Add or update a document type">
        <Form action={saveDocumentType} className="grid grid-cols-3 gap-3">
          <Labeled label="Key"><input name="key" required className={inputCls} /></Labeled><Labeled label="Label"><input name="label" required className={inputCls} /></Labeled>
          <Labeled label="AI assistance"><select name="aiAssistance" className={inputCls}><option>allowed</option><option>forbidden</option><option>unspecified</option></select></Labeled>
          <Labeled label="Word limit"><input name="wordLimit" type="number" className={inputCls} /></Labeled><Labeled label="Page limit"><input name="pageLimit" type="number" className={inputCls} /></Labeled>
          <Labeled label="Template URL"><input name="template" className={inputCls} /></Labeled><Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled><SubmitButton className={btnPrimary}>Save</SubmitButton>
        </Form>
      </Card>
      <Card className="mb-4" title={`Writing templates (${templates.length})`}>
        <Form action={saveWritingTemplate} className="grid grid-cols-2 gap-3">
          <Labeled label="Key"><input name="key" required className={inputCls} /></Labeled><Labeled label="Title"><input name="title" required className={inputCls} /></Labeled>
          <Labeled label="Document type"><select name="documentType" className={inputCls}>{docTypes.map((d) => <option key={d.key}>{d.key}</option>)}</select></Labeled><Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <div className="col-span-2"><Labeled label="Template body"><textarea name="body" rows={6} required className={inputCls} /></Labeled></div><SubmitButton className={btnPrimary}>Save template</SubmitButton>
        </Form>
      </Card>
    </div>
  );
}
