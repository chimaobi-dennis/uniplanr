import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "./_lib/permissions";
import { getEditionAdmin, listEditionViews } from "./_lib/repo";
import { bulkStatus } from "./actions";
import Link from "next/link";
import { Badge, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "./_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function CatalogPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [ctx, q, all] = await Promise.all([guardPage(P.catalogRead), searchParams, listEditionViews()]);
  const status = sp1(q.status), review = sp1(q.review), text = sp1(q.q)?.toLowerCase();
  const own = ctx.actor.roles.includes("catalog_contributor") && !ctx.actor.roles.some((r) => ["catalog_manager", "admin", "owner"].includes(r));
  // Contributors only see their own drafts (plus published ones): look up submitters just for them.
  const submitters = new Map<string, string | undefined>();
  if (own) await Promise.all(all.filter((v) => v.edition.reviewStatus !== "published").map(async (v) => submitters.set(v.edition.id, (await getEditionAdmin(v.edition.id))?.submission.submittedBy)));
  const rows = all.filter((v) =>
    (!status || v.edition.status === status) && (!review || v.edition.reviewStatus === review) &&
    (!text || `${v.program.name} ${v.edition.programCode} ${v.university.name}`.toLowerCase().includes(text)) &&
    (!own || submitters.get(v.edition.id) === ctx.actor.userId || v.edition.reviewStatus === "published"));
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title="Programmes and editions" sub={`${rows.length} editions`} actions={<>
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
        <SubmitButton className={btn}>Filter</SubmitButton>
      </form>
      <Table head={["Programme", "University", "Code", "Intake", "Status", "Review", "Deadline"]}>
        {rows.map((v) => (
          <tr key={v.edition.id}>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/catalog/editions/${v.edition.id}`}>{v.program.name}</Link></td>
            <td className="px-2 py-2">{v.university.name}</td><td className="px-2 py-2 font-mono">{v.edition.programCode}</td>
            <td className="px-2 py-2">{v.edition.intakeTerm} {v.edition.academicYear}</td>
            <td className="px-2 py-2"><Badge>{v.edition.status}</Badge></td>
            <td className="px-2 py-2"><Badge tone={v.edition.reviewStatus === "published" ? "good" : v.edition.reviewStatus === "in_review" ? "warn" : "neutral"}>{v.edition.reviewStatus}</Badge></td>
            <td className="px-2 py-2">{v.edition.deadlines.application?.at.slice(0, 10) ?? "-"}</td>
          </tr>
        ))}
      </Table>
      <Form action={bulkStatus} className="mt-4 flex flex-wrap items-end gap-2 rounded border border-neutral-200 p-3">
        <input type="hidden" name="ids" value={rows.map((r) => r.edition.id).join(",")} />
        <span className="text-sm">Bulk: set all {rows.length} filtered editions to</span>
        <select name="status" className={`${input} max-w-[9rem]`} aria-label="New status">{["open", "closed", "archived"].map((s) => <option key={s}>{s}</option>)}</select>
        <input name="reason" required className={`${input} max-w-xs`} placeholder="Reason (required)" aria-label="Reason" />
        <SubmitButton className={btnPrimary}>Apply</SubmitButton>
      </Form>
    </main>
  );
}
