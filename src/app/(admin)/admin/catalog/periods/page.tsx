import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { listEditionViews, listPeriods, getTemplates } from "../_lib/repo";
import { newId } from "../_lib/run";
import { runLinkCheck, savePeriod, saveTemplates } from "../actions";
import { Badge, Card, Field, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function PeriodsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, views, periods, tpl] = await Promise.all([guardPage(P.catalogRead), searchParams, listEditionViews(), listPeriods(), getTemplates()]);
  const eds = views.map((v) => v.edition).filter((e) => e.reviewStatus === "published");
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Admission periods and portal link templates" sub="Nothing hardcodes a period id or code. URLs are generated from these templates." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Table head={["Label", "Portal id", "Portal code", "Term", "Status"]}>
        {periods.map((p) => <tr key={p.id}><td className="px-2 py-2">{p.label}</td><td className="px-2 py-2">{p.portalPeriodId}</td><td className="px-2 py-2 font-mono">{p.portalPeriodCode}</td><td className="px-2 py-2">{p.term} {p.year}</td><td className="px-2 py-2"><Badge>{p.status}</Badge></td></tr>)}
      </Table>
      <Card title="Add or update a period">
        <Form action={savePeriod} className="grid grid-cols-4 gap-3">
          <input type="hidden" name="id" value={newId("ap")} />
          <Field label="Portal period id"><input name="portalPeriodId" required className={input} /></Field>
          <Field label="Portal period code"><input name="portalPeriodCode" required className={input} /></Field>
          <Field label="Label"><input name="label" required className={input} /></Field>
          <Field label="Term"><select name="term" className={input}><option>autumn</option><option>spring</option></select></Field>
          <Field label="Year"><input name="year" type="number" required className={input} /></Field>
          <Field label="Status"><select name="status" className={input}><option>upcoming</option><option>open</option><option>closed</option></select></Field>
          <Field label="Reason"><input name="reason" className={input} /></Field>
          <SubmitButton className={btnPrimary}>Save period</SubmitButton>
        </Form>
      </Card>
      <Card title={`Link templates (version ${tpl.version})`}>
        <Form action={saveTemplates} className="space-y-3">
          <Field label="Add to application" hint="Placeholders: {period_code} {program_code}"><input name="addToBasket" defaultValue={tpl.addToBasket} className={input} /></Field>
          <Field label="Find on portal (fallback)" hint="{program_code} {period_id}"><input name="search" defaultValue={tpl.search} className={input} /></Field>
          <Field label="Listing crawl" hint="{period_id}"><input name="listingCrawl" defaultValue={tpl.listingCrawl} className={input} /></Field>
          <Field label="Reason"><input name="reason" required minLength={5} className={input} /></Field>
          <SubmitButton className={btnPrimary}>Save templates</SubmitButton>
        </Form>
      </Card>
      <Card title="Link health">
        <Table head={["Edition", "Code", "Health"]}>
          {eds.map((e) => <tr key={e.id}><td className="px-2 py-2">{e.id}</td><td className="px-2 py-2 font-mono">{e.portal.programCode}</td><td className="px-2 py-2"><Badge tone={e.portal.linkHealth === "ok" ? "good" : e.portal.linkHealth === "broken" ? "bad" : "warn"}>{e.portal.linkHealth}</Badge></td></tr>)}
        </Table>
        <Form action={runLinkCheck} className="mt-3"><SubmitButton className={btn}>Re-check links now</SubmitButton></Form>
      </Card>
    </main>
  );
}
