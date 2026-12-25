import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { listEditionViews, listPeriods, getTemplates } from "../_lib/repo";
import { newId } from "../_lib/run";
import { runLinkCheck, savePeriod, saveTemplates } from "../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Labeled, Notice, PageHeader, Table, btn, btnPrimary, inputCls, one, type SP } from "../../../_ui";

export default async function PeriodsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, views, periods, tpl] = await Promise.all([guardPage(P.catalogRead), searchParams, listEditionViews(), listPeriods(), getTemplates()]);
  const eds = views.map((v) => v.edition).filter((e) => e.reviewStatus === "published");
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Admission periods and portal link templates" desc="Nothing hardcodes a period id or code. URLs are generated from these templates." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Table head={["Label", "Portal id", "Portal code", "Term", "Status"]}>
        {periods.map((p) => <tr key={p.id}><td className="px-2 py-2">{p.label}</td><td className="px-2 py-2">{p.portalPeriodId}</td><td className="px-2 py-2 font-mono">{p.portalPeriodCode}</td><td className="px-2 py-2">{p.term} {p.year}</td><td className="px-2 py-2"><Badge>{p.status}</Badge></td></tr>)}
      </Table>
      <Card className="mb-4" title="Add or update a period">
        <Form action={savePeriod} className="grid grid-cols-4 gap-3">
          <input type="hidden" name="id" value={newId("ap")} />
          <Labeled label="Portal period id"><input name="portalPeriodId" required className={inputCls} /></Labeled>
          <Labeled label="Portal period code"><input name="portalPeriodCode" required className={inputCls} /></Labeled>
          <Labeled label="Label"><input name="label" required className={inputCls} /></Labeled>
          <Labeled label="Term"><select name="term" className={inputCls}><option>autumn</option><option>spring</option></select></Labeled>
          <Labeled label="Year"><input name="year" type="number" required className={inputCls} /></Labeled>
          <Labeled label="Status"><select name="status" className={inputCls}><option>upcoming</option><option>open</option><option>closed</option></select></Labeled>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <SubmitButton className={btnPrimary}>Save period</SubmitButton>
        </Form>
      </Card>
      <Card className="mb-4" title={`Link templates (version ${tpl.version})`}>
        <Form action={saveTemplates} className="space-y-3">
          <Labeled label="Add to application" hint="Placeholders: {period_code} {program_code}"><input name="addToBasket" defaultValue={tpl.addToBasket} className={inputCls} /></Labeled>
          <Labeled label="Find on portal (fallback)" hint="{program_code} {period_id}"><input name="search" defaultValue={tpl.search} className={inputCls} /></Labeled>
          <Labeled label="Listing crawl" hint="{period_id}"><input name="listingCrawl" defaultValue={tpl.listingCrawl} className={inputCls} /></Labeled>
          <Labeled label="Reason"><input name="reason" required minLength={5} className={inputCls} /></Labeled>
          <SubmitButton className={btnPrimary}>Save templates</SubmitButton>
        </Form>
      </Card>
      <Card className="mb-4" title="Link health">
        <Table head={["Edition", "Code", "Health"]}>
          {eds.map((e) => <tr key={e.id}><td className="px-2 py-2">{e.id}</td><td className="px-2 py-2 font-mono">{e.portal.programCode}</td><td className="px-2 py-2"><Badge tone={e.portal.linkHealth === "ok" ? "green" : e.portal.linkHealth === "broken" ? "red" : "amber"}>{e.portal.linkHealth}</Badge></td></tr>)}
        </Table>
        <Form action={runLinkCheck} className="mt-3"><SubmitButton className={btn}>Re-check links now</SubmitButton></Form>
      </Card>
    </div>
  );
}
