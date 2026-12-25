import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { PAGE_SIZES, getAdminRuntime, guardPage, parsePaging } from "@/modules/admin";
import { newId } from "../_lib/run";
import { P } from "../_lib/permissions";
import { listPeriods, listPrograms } from "../_lib/repo";
import { findDuplicatePrograms } from "../_lib/staleness";
import { mergePrograms, saveProgram } from "../actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card, ConfirmCheck, Labeled, Notice, PageHeader, Pager, Table, btn, btnPrimary, hrefWith, inputCls, one, type SP } from "../../../_ui";

const PATH = "/admin/catalog/programmes";

export default async function ProgrammesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.catalogRead), searchParams]);
  const lists = getAdminRuntime().catalogLists;
  const text = one(q.q)?.trim(), paging = parsePaging(q);
  const keepId = one(q.keep), dropId = one(q.drop), showDups = one(q.dups) === "1";
  // One page of programmes from the server. The duplicate scan reads every programme, so it only runs when asked for.
  const [list, unis, periods, dups, merge] = await Promise.all([
    lists.programmes({ q: text }, paging), lists.universityOptions(), listPeriods(),
    showDups ? listPrograms().then((all) => findDuplicatePrograms(all)) : null,
    keepId && dropId ? lists.programmeMergeImpact(keepId, dropId) : null,
  ]);
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title="Programmes (stable identity)" desc="Editions hold the yearly data; the programme keeps its slug." />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {keepId && dropId && (
        <Card className="mb-4" title="Confirm merge">
          {!merge ? <p className="text-sm">These two programmes cannot be merged: one of them was not found, or both are the same. <Link className="underline" href={hrefWith(PATH, q, { keep: undefined, drop: undefined })}>Back</Link></p> : (
            <Form action={mergePrograms} className="grid gap-3 text-sm">
              <input type="hidden" name="keepId" value={merge.keep.id} /><input type="hidden" name="dropId" value={merge.drop.id} />
              <dl className="grid gap-2 min-[700px]:grid-cols-2">
                <div className="rounded border border-emerald-300 bg-emerald-50 p-3"><dt className="text-xs font-semibold uppercase">Survives</dt><dd className="font-medium">{merge.keep.name}</dd><dd className="text-xs text-muted">{merge.keep.detail}</dd></div>
                <div className="rounded border border-red-300 bg-red-50 p-3"><dt className="text-xs font-semibold uppercase">Merged away</dt><dd className="font-medium">{merge.drop.name}</dd><dd className="text-xs text-muted">{merge.drop.detail}</dd></div>
              </dl>
              <p><strong>{merge.moving} edition{merge.moving === 1 ? "" : "s"}</strong> and the code history move to “{merge.keep.name}”. “{merge.drop.name}” stops being listed; its address keeps redirecting. There is no undo on this screen.</p>
              <p><Link className="underline" href={hrefWith(PATH, q, { keep: merge.drop.id, drop: merge.keep.id })}>Keep “{merge.drop.name}” instead</Link></p>
              <label className="block max-w-md">Reason (kept in the audit log)<input name="reason" required minLength={5} className={inputCls} /></label>
              <ConfirmCheck>Yes, merge “{merge.drop.name}” into “{merge.keep.name}” and move {merge.moving} edition{merge.moving === 1 ? "" : "s"}.</ConfirmCheck>
              <div className="flex gap-2"><SubmitButton className={btnPrimary}>Merge 1 programme, move {merge.moving} edition{merge.moving === 1 ? "" : "s"}</SubmitButton><Link className={btn} href={hrefWith(PATH, q, { keep: undefined, drop: undefined })}>Cancel</Link></div>
            </Form>
          )}
        </Card>
      )}
      <form className="mb-3 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={text} placeholder="Search name, slug, university" className={`${inputCls} max-w-xs`} aria-label="Search programmes" />
        {q.pageSize && <input type="hidden" name="pageSize" value={paging.pageSize} />}
        <SubmitButton className={btn}>Search</SubmitButton>
      </form>
      <Table head={["Name", "Slug", "University", "Level", "Field", "Status"]}>
        {list.items.map((p) => <tr key={p.id}><td className="px-2 py-2">{p.name}</td><td className="px-2 py-2 font-mono">{p.slug}</td><td className="px-2 py-2">{p.universityName}</td><td className="px-2 py-2">{p.level}</td><td className="px-2 py-2">{p.field}</td><td className="px-2 py-2">{p.status}</td></tr>)}
      </Table>
      {list.items.length === 0 && <p className="mt-3 text-sm text-muted">No programmes match.</p>}
      <div className="mb-4"><Pager path={PATH} sp={q} page={list.page} pages={list.pages} total={list.total} pageSize={list.pageSize} sizes={PAGE_SIZES} noun="programmes" /></div>
      <Card className="mb-4" title="Create programme">
        <Form action={saveProgram} className="grid grid-cols-3 gap-3">
          <input type="hidden" name="id" value={`${newId("prog")}`} />
          <Labeled label="Name"><input name="name" required className={inputCls} /></Labeled>
          <Labeled label="Slug"><input name="slug" required pattern="[a-z0-9-]+" className={inputCls} /></Labeled>
          <Labeled label="University"><select name="universityId" className={inputCls}>{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Labeled>
          <Labeled label="Level"><select name="level" className={inputCls}>{["bachelor", "master", "phd"].map((s) => <option key={s}>{s}</option>)}</select></Labeled>
          <Labeled label="Field"><input name="field" required className={inputCls} /></Labeled>
          <Labeled label="Language of instruction"><input name="language" list="prog-langs" defaultValue="en" maxLength={8} required className={inputCls} /><datalist id="prog-langs">{["en", "sv", "de", "fr", "es", "nl", "fi", "da", "no"].map((l) => <option key={l} value={l} />)}</datalist></Labeled>
          <Labeled label="Study pace"><select name="studyPace" className={inputCls}><option value="">Not set</option><option value="full_time">Full time</option><option value="part_time">Part time</option></select></Labeled>
          <Labeled label="Duration (months)"><input name="durationMonths" type="number" min={1} max={120} className={inputCls} /></Labeled>
          <Labeled label="Credits (ECTS)"><input name="credits" type="number" min={1} step="0.5" className={inputCls} /></Labeled>
          <div className="col-span-2"><Labeled label="Description" hint="Shown on the programme page. Never used for eligibility."><textarea name="description" rows={3} maxLength={4000} className={inputCls} /></Labeled></div>
          <fieldset className="col-span-3 grid grid-cols-3 gap-3 rounded border border-black/10 p-3">
            <legend className="px-1 text-sm font-medium">First edition (optional: creates a draft with the programme)</legend>
            <Labeled label="Admission period"><select name="admissionPeriodId" className={inputCls}><option value="">No edition yet</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.portalPeriodCode})</option>)}</select></Labeled>
            <Labeled label="Programme code (portal)"><input name="programCode" className={inputCls} /></Labeled>
            <Labeled label="Application deadline"><input name="applicationDeadline" type="datetime-local" className={inputCls} /></Labeled>
            <Labeled label="Fee currency"><input name="currency" maxLength={3} placeholder="SEK" className={inputCls} /></Labeled>
            <Labeled label="Tuition, total (amount)"><input name="tuitionTotal" type="number" min={0} step="0.01" className={inputCls} /></Labeled>
            <Labeled label="Application fee (amount)"><input name="applicationFee" type="number" min={0} step="0.01" className={inputCls} /></Labeled>
            <p className="col-span-3 text-xs text-muted">The edition is saved as a draft and flagged for verification. Publishing is a separate step.</p>
          </fieldset>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <SubmitButton className={btnPrimary}>Create</SubmitButton>
        </Form>
      </Card>
      <Card className="mb-4" title={dups ? `Possible duplicates (${dups.length})` : "Possible duplicates"}>
        {!dups && <p className="text-sm"><Link className={btn} href={hrefWith(PATH, q, { dups: "1" })}>Check all {list.total} programmes for duplicates</Link> <span className="ml-2 text-xs text-muted">Compares every programme with the others at the same university and level, so it takes a moment.</span></p>}
        {dups?.length === 0 && <p className="text-sm text-muted">None found.</p>}
        {dups?.map(([a, b]) => (
          <div key={a.id + b.id} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <span>{a.name} ↔ {b.name}</span>
            <Link className={btn} href={hrefWith(PATH, q, { keep: a.id, drop: b.id })}>Review merge (keep the first)</Link>
            <Link className={btn} href={hrefWith(PATH, q, { keep: b.id, drop: a.id })}>Review merge (keep the second)</Link>
          </div>
        ))}
        {dups && dups.length > 0 && <p className="mt-2 text-xs text-muted">Nothing is merged from this list: each link opens a confirmation that names the programme that survives and how many editions move.</p>}
      </Card>
    </div>
  );
}
