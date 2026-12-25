import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { PAGE_SIZES, getAdminRuntime, guardPage, parsePaging } from "@/modules/admin";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { mergeUniversities } from "../catalog/actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, ConfirmCheck, Notice, PageHeader, Pager, Table, btn, btnPrimary, hrefWith, inputCls, one, type SP } from "../../_ui";

const PATH = "/admin/universities";

export default async function UniversitiesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.universitiesEdit), searchParams]);
  const lists = getAdminRuntime().catalogLists;
  const text = one(q.q)?.trim(), paging = parsePaging(q);
  const keepId = one(q.keep), dropId = one(q.drop);
  // One page of universities (with their programme counts) from the server; the pickers below only need id and name.
  const [list, options, merge] = await Promise.all([lists.universities({ q: text }, paging), lists.universityOptions(), keepId && dropId ? lists.universityMergeImpact(keepId, dropId) : null]);
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Universities" actions={<Link className={btnPrimary} href={`/admin/universities/${newId("uni")}`}>New university</Link>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {keepId && dropId && (
        <Card className="mb-4" title="Confirm merge">
          {!merge ? <p className="text-sm">These two universities cannot be merged: one of them was not found, or you chose the same university twice. <Link className="underline" href={hrefWith(PATH, q, { keep: undefined, drop: undefined })}>Back</Link></p> : (
            <Form action={mergeUniversities} className="grid gap-3 text-sm">
              <input type="hidden" name="keepId" value={merge.keep.id} /><input type="hidden" name="dropId" value={merge.drop.id} />
              <dl className="grid gap-2 min-[700px]:grid-cols-2">
                <div className="rounded border border-emerald-300 bg-emerald-50 p-3"><dt className="text-xs font-semibold uppercase">Survives</dt><dd className="font-medium">{merge.keep.name}</dd><dd className="text-xs text-muted">{merge.keep.detail}</dd></div>
                <div className="rounded border border-red-300 bg-red-50 p-3"><dt className="text-xs font-semibold uppercase">Merged away</dt><dd className="font-medium">{merge.drop.name}</dd><dd className="text-xs text-muted">{merge.drop.detail}</dd></div>
              </dl>
              <p><strong>{merge.moving} programme{merge.moving === 1 ? "" : "s"}</strong> and any scholarships of “{merge.drop.name}” move to “{merge.keep.name}”. “{merge.drop.name}” is set to inactive (it is not deleted). There is no undo on this screen.</p>
              <p><Link className="underline" href={hrefWith(PATH, q, { keep: merge.drop.id, drop: merge.keep.id })}>Keep “{merge.drop.name}” instead</Link></p>
              <label className="block max-w-md">Reason (kept in the audit log)<input name="reason" required minLength={5} className={inputCls} /></label>
              <ConfirmCheck>Yes, merge “{merge.drop.name}” into “{merge.keep.name}” and move {merge.moving} programme{merge.moving === 1 ? "" : "s"}.</ConfirmCheck>
              <div className="flex gap-2"><SubmitButton className={btnPrimary}>Merge 1 university, move {merge.moving} programme{merge.moving === 1 ? "" : "s"}</SubmitButton><Link className={btn} href={hrefWith(PATH, q, { keep: undefined, drop: undefined })}>Cancel</Link></div>
            </Form>
          )}
        </Card>
      )}
      <form className="mb-3 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={text} placeholder="Search name, code, city" className={`${inputCls} max-w-xs`} aria-label="Search universities" />
        {q.pageSize && <input type="hidden" name="pageSize" value={paging.pageSize} />}
        <SubmitButton className={btn}>Search</SubmitButton>
      </form>
      <Table head={["Name", "Code", "City", "Ranking", "Partner", "Programmes", "Status"]}>
        {list.items.map((u) => <tr key={u.id}><td className="px-2 py-2"><Link className="underline" href={`/admin/universities/${u.id}`}>{u.name}</Link></td><td className="px-2 py-2 font-mono">{u.universityCode}</td><td className="px-2 py-2">{u.city}</td><td className="px-2 py-2">{u.ranking ?? "-"}</td><td className="px-2 py-2">{u.partnership ? <Badge tone="green">partner</Badge> : "-"}</td><td className="px-2 py-2">{u.programmes}</td><td className="px-2 py-2">{u.status}</td></tr>)}
      </Table>
      {list.items.length === 0 && <p className="mt-3 text-sm text-muted">No universities match.</p>}
      <div className="mb-4"><Pager path={PATH} sp={q} page={list.page} pages={list.pages} total={list.total} pageSize={list.pageSize} sizes={PAGE_SIZES} noun="universities" /></div>
      <Card className="mb-4" title="Merge duplicate universities">
        {/* Step 1 only chooses the two records. Nothing changes until the confirmation above is ticked and submitted. */}
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="text-sm">Keep (survives)<select name="keep" defaultValue={keepId} className={`${inputCls} max-w-xs`}>{options.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="text-sm">Merge away<select name="drop" defaultValue={dropId} className={`${inputCls} max-w-xs`}>{options.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <SubmitButton className={btn}>Review merge</SubmitButton>
        </form>
        <p className="mt-2 text-xs text-muted">The next step shows which university survives and how many programmes move, and asks you to confirm.</p>
      </Card>
    </div>
  );
}
