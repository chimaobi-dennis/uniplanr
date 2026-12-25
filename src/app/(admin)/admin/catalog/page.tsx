import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { PAGE_SIZES, getAdminRuntime, guardPage, parsePaging } from "@/modules/admin";
import { P } from "./_lib/permissions";
import { bulkStatus } from "./actions";
import Link from "next/link";
import { Badge, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "./_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmCheck, Pager } from "../../_ui";

export default async function CatalogPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [ctx, q] = await Promise.all([guardPage(P.catalogRead), searchParams]);
  const status = sp1(q.status), review = sp1(q.review), text = sp1(q.q)?.trim();
  const own = ctx.actor.roles.includes("catalog_contributor") && !ctx.actor.roles.some((r) => ["catalog_manager", "admin", "owner"].includes(r));
  // One page of rows, filtered and counted by the server. Contributors only see their own drafts (plus published ones).
  const paging = parsePaging(q);
  const list = await getAdminRuntime().catalogLists.editions({ q: text, status, review, ownOrPublishedFor: own ? ctx.actor.userId : undefined }, paging);
  const rows = list.items;
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title="Programmes and editions" sub={`${list.total} editions`} actions={<>
        <Link className={btnPrimary} href="/admin/catalog/editions/new">New edition</Link>
        <Link className={btn} href="/admin/catalog/programmes">Programmes</Link>
        <Link className={btn} href="/admin/catalog/staleness">Staleness board</Link>
        <Link className={btn} href="/admin/catalog/import">Import / export</Link>
        <Link className={btn} href="/admin/catalog/roll-forward">Roll-forward</Link>
        <Link className={btn} href="/admin/catalog/periods">Periods &amp; portal links</Link>
      </>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <form className="mb-3 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={text} placeholder="Search name, code, university" className={`${input} max-w-xs`} aria-label="Search" />
        <select name="status" defaultValue={status ?? ""} className={`${input} max-w-[10rem]`} aria-label="Public status"><option value="">Any status</option>{["expected", "open", "closed", "archived"].map((s) => <option key={s}>{s}</option>)}</select>
        <select name="review" defaultValue={review ?? ""} className={`${input} max-w-[10rem]`} aria-label="Review status"><option value="">Any review</option>{["draft", "in_review", "published", "archived"].map((s) => <option key={s}>{s}</option>)}</select>
        {q.pageSize && <input type="hidden" name="pageSize" value={paging.pageSize} />}
        <SubmitButton className={btn}>Filter</SubmitButton>
      </form>
      <Table head={["Programme", "University", "Code", "Intake", "Status", "Review", "Deadline"]}>
        {rows.map((v) => (
          <tr key={v.id}>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/catalog/editions/${v.id}`}>{v.programName}</Link></td>
            <td className="px-2 py-2">{v.universityName}</td><td className="px-2 py-2 font-mono">{v.programCode}</td>
            <td className="px-2 py-2">{v.intakeTerm} {v.academicYear}</td>
            <td className="px-2 py-2"><Badge>{v.status}</Badge></td>
            <td className="px-2 py-2"><Badge tone={v.reviewStatus === "published" ? "good" : v.reviewStatus === "in_review" ? "warn" : "neutral"}>{v.reviewStatus}</Badge></td>
            <td className="px-2 py-2">{v.applicationDeadline?.slice(0, 10) ?? "-"}</td>
          </tr>
        ))}
      </Table>
      {rows.length === 0 && <p className="mt-3 text-sm text-neutral-600">No editions match.</p>}
      <Pager path="/admin/catalog" sp={q} page={list.page} pages={list.pages} total={list.total} pageSize={list.pageSize} sizes={PAGE_SIZES} noun="editions" />
      {rows.length > 0 && (
        <details className="mt-4 rounded border border-neutral-200">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Bulk: change the public status of the {rows.length} editions on this page</summary>
          <Form action={bulkStatus} className="grid gap-3 border-t border-neutral-200 p-3">
            <input type="hidden" name="ids" value={rows.map((r) => r.id).join(",")} />
            <p className="text-sm">This changes <strong>{rows.length} editions</strong>: the ones listed above on page {list.page} of {list.pages}{list.total > rows.length ? ` (not all ${list.total} that match the filter)` : ""}. Published editions change for students straight away.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">New status <select name="status" className={`${input} max-w-[9rem]`}>{["open", "closed", "archived"].map((s) => <option key={s}>{s}</option>)}</select></label>
              <input name="reason" required className={`${input} max-w-xs`} placeholder="Reason (required)" aria-label="Reason" />
            </div>
            <ConfirmCheck>Yes, change the status of these {rows.length} editions.</ConfirmCheck>
            <div><SubmitButton className={btnPrimary}>Apply to {rows.length} editions</SubmitButton></div>
          </Form>
        </details>
      )}
    </div>
  );
}
