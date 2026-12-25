import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { getAdminRuntime, guardPage } from "@/modules/admin";
import { getIngestion } from "@/modules/ingestion";
import { P } from "../../catalog/_lib/permissions";
import { isExpectedOnly } from "../../catalog/_lib/rollforward";
import { bulkAccept, bulkAcceptNew, publishReviewedEditions } from "../actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { BULK_ACCEPT_LIMIT, BULK_ACCEPT_NEW_LIMIT, previewBulkAccept, previewBulkAcceptNew } from "../bulk-preview";
import { Badge, Card, ConfirmCheck, Notice, PageHeader, Table, btn, btnPrimary, hrefWith, inputCls, one, type SP } from "../../../_ui";

const PATH = "/admin/ingestion/review";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function ReviewQueue({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.ingestionRead), searchParams]);
  const kind = one(q.kind) as never;
  const jobId = one(q.job);
  const step = one(q.confirm); // "accept" | "accept_new" | "publish": the confirmation step of a bulk action
  const [{ items }, accept, acceptNew, unpublished] = await Promise.all([
    getIngestion().listReviewItems({ status: "pending", ...(kind ? { kind } : {}), ...(jobId ? { jobId } : {}) }, { limit: 200 }),
    // Counted only on the confirmation step, with the same selection the action uses.
    step === "accept" ? previewBulkAccept() : null,
    step === "accept_new" ? previewBulkAcceptNew(jobId) : null,
    step === "publish" ? getAdminRuntime().catalogLists.unpublishedEditionCount() : null,
  ]);
  // Links to and from a confirmation step keep the filters but drop the result message of an earlier bulk action.
  const to = (confirm?: string) => hrefWith(PATH, q, { confirm, accepted: undefined, refused: undefined, acceptedNew: undefined, written: undefined, notApplied: undefined, published: undefined, skipped: undefined, why: undefined });
  const cancel = <Link className={btn} href={to()}>Cancel</Link>;
  const reason = <label className="block max-w-md text-sm">Reason (kept in the audit log)<input name="reason" required minLength={5} className={inputCls} /></label>;
  return (
    <div className="mx-auto max-w-6xl p-4">
      <PageHeader title="Review queue" desc={`${items.length} pending`} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      {one(q.accepted) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">Accepted {one(q.accepted)}; {one(q.refused)} kept for manual review (changes beyond expected, or anomaly flags).</p>}
      {accept && (
        <Card className="mb-4" title="Confirm: bulk-accept expected changes">
          {accept.accept.length === 0 ? <p className="text-sm">Nothing to accept: no pending item has only expected changes. {plural(accept.refuse.length, "item")} need a manual decision. {cancel}</p> : (
            <Form action={bulkAccept} className="grid gap-3 text-sm">
              <input type="hidden" name="expected" value={accept.accept.length} />
              <p>This accepts <strong>{plural(accept.accept.length, "review item")}</strong> across all runs (only a new code, or dates shifted by a year). <strong>{accept.refuse.length}</strong> stay for manual review. Accepting does not publish.{accept.accept.length + accept.refuse.length >= BULK_ACCEPT_LIMIT ? ` Only the first ${BULK_ACCEPT_LIMIT} pending items are looked at in one go.` : ""}</p>
              <details><summary className="cursor-pointer">Show the {plural(accept.accept.length, "item")}</summary><ul className="mt-1 list-disc pl-5">{accept.accept.slice(0, 50).map((i) => <li key={i.id}>{i.subject.label}</li>)}{accept.accept.length > 50 && <li>and {accept.accept.length - 50} more</li>}</ul></details>
              {reason}
              <ConfirmCheck>Yes, accept these {plural(accept.accept.length, "item")}.</ConfirmCheck>
              <div className="flex gap-2"><SubmitButton className={btnPrimary}>Accept {plural(accept.accept.length, "item")}</SubmitButton>{cancel}</div>
            </Form>
          )}
        </Card>
      )}
      {acceptNew && (
        <Card className="mb-4" title="Confirm: accept all new programmes">
          {acceptNew.accept.length === 0 ? <p className="text-sm">Nothing to accept: no new programme without anomalies has a source attached. {plural(acceptNew.refuse.length, "item")} need a manual decision. {cancel}</p> : (
            <Form action={bulkAcceptNew} className="grid gap-3 text-sm">
              {jobId && <input type="hidden" name="jobId" value={jobId} />}
              <input type="hidden" name="expected" value={acceptNew.accept.length} />
              <p>This accepts <strong>{plural(acceptNew.accept.length, "new programme")}</strong>{jobId ? " from this run" : " across all runs"} and writes each as a draft. <strong>{acceptNew.refuse.length}</strong> stay for manual review (anomaly, or no source). Nothing is published.{acceptNew.accept.length + acceptNew.refuse.length >= BULK_ACCEPT_NEW_LIMIT ? ` Only the first ${BULK_ACCEPT_NEW_LIMIT} pending items are looked at in one go.` : ""}</p>
              <details><summary className="cursor-pointer">Show the {plural(acceptNew.accept.length, "programme")}</summary><ul className="mt-1 list-disc pl-5">{acceptNew.accept.slice(0, 50).map((i) => <li key={i.id}>{i.subject.label}</li>)}{acceptNew.accept.length > 50 && <li>and {acceptNew.accept.length - 50} more</li>}</ul></details>
              {reason}
              <ConfirmCheck>Yes, accept these {plural(acceptNew.accept.length, "new programme")} as drafts.</ConfirmCheck>
              <div className="flex gap-2"><SubmitButton className={btnPrimary}>Accept {plural(acceptNew.accept.length, "new programme")}</SubmitButton>{cancel}</div>
            </Form>
          )}
        </Card>
      )}
      {unpublished != null && (
        <Card className="mb-4" title="Confirm: publish reviewed editions">
          {unpublished === 0 ? <p className="text-sm">Nothing to publish: every edition is already published. {cancel}</p> : (
            <Form action={publishReviewedEditions} className="grid gap-3 text-sm">
              <p>This can publish <strong>up to {plural(unpublished, "edition")}</strong>: that is every edition not published yet. Only those whose review items are all decided, with at least one approved and nothing left to verify, are published; the rest are skipped and listed with the reason. Published editions are visible to students at once. The exact number is shown afterwards.</p>
              {reason}
              <ConfirmCheck>Yes, publish every reviewed edition that is ready (up to {unpublished}).</ConfirmCheck>
              <div className="flex gap-2"><SubmitButton className={btnPrimary}>Publish up to {plural(unpublished, "edition")}</SubmitButton>{cancel}</div>
            </Form>
          )}
        </Card>
      )}
      {/* Bulk actions start with a link: the next screen says how many records are affected and asks for a reason and a tick. */}
      <ul className="mb-3 grid gap-2 text-sm">
        <li className="flex flex-wrap items-center gap-2"><Link className={btnPrimary} href={to("accept")}>Bulk-accept expected changes…</Link><span className="text-xs text-muted">Only new code / dates shifted by a year. Any anomaly flag blocks bulk accept. Accepting does not publish.</span></li>
      {one(q.acceptedNew) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">Accepted {one(q.acceptedNew)} new programmes ({one(q.written)} written as drafts{one(q.notApplied) !== "0" ? `, ${one(q.notApplied)} accepted but not written: open them to see why` : ""}); {one(q.refused)} kept for manual review. Nothing was published.</p>}
      {one(q.published) && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm">Published {one(q.published)} editions; {one(q.skipped)} skipped.{one(q.why) ? ` ${one(q.why)}` : ""}</p>}
        <li className="flex flex-wrap items-center gap-2"><Link className={btn} href={to("accept_new")}>Accept all new programmes with no anomalies…</Link><span className="text-xs text-muted">Only new programmes that have a source attached. Writes them as drafts. Does not publish.</span></li>
        <li className="flex flex-wrap items-center gap-2"><Link className={btnPrimary} href={to("publish")}>Publish reviewed editions…</Link><span className="text-xs text-muted">Publishes drafts whose items are all decided and that have nothing left to verify. The rest are listed with the reason.</span></li>
      </ul>
      <Table head={["Subject", "Kind", "Summary", "Flags", ""]}>
        {items.map((i) => (
          <tr key={i.id}>
            <td className="px-2 py-2">{i.subject.label}</td><td className="px-2 py-2">{i.kind}</td>
            <td className="px-2 py-2">{i.summary ?? `${i.diffs.length} field changes`}</td>
            <td className="px-2 py-2 space-x-1">{i.anomalies.map((a) => <Badge key={a} tone="red">{a}</Badge>)}{isExpectedOnly(i) && <Badge tone="green">expected</Badge>}</td>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/ingestion/review/${i.id}`}>Open</Link></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
