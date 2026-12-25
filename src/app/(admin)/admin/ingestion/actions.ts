"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { AppError } from "@/contracts";
import { getIngestion } from "@/modules/ingestion";
import { adminAction } from "@/modules/admin";
import { enforce } from "@/lib/rate-limit";
import { P } from "../catalog/_lib/permissions";
import { confirmed, runForm } from "../catalog/_lib/run";
import { assertWithinCap, previewCost } from "../catalog/_lib/rollforward";
import { previewBulkAccept, previewBulkAcceptNew } from "./bulk-preview";

const reason = z.string().optional();
const URL_KINDS = new Set(["portal_listing", "university_page", "si_pdf"]);
const Start = z.object({ kind: z.enum(["portal_listing", "university_page", "si_pdf", "csv", "manual_html"]), url: z.string().optional(), admissionPeriodId: z.string().optional(), content: z.string().optional(), capUsd: z.coerce.number().positive().default(25), pages: z.coerce.number().int().default(1), reason })
  .superRefine((v, ctx) => {
    const url = v.url?.trim();
    if (URL_KINDS.has(v.kind) && !v.content?.trim()) {
      if (!url) ctx.addIssue({ code: "custom", path: ["url"], message: "Enter the address (URL) of the page to read." });
      else if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) ctx.addIssue({ code: "custom", path: ["url"], message: "Enter a full address starting with https://" });
    }
    if ((v.kind === "csv" || v.kind === "manual_html") && !v.content?.trim()) ctx.addIssue({ code: "custom", path: ["content"], message: v.kind === "csv" ? "Paste the CSV or JSON to import." : "Paste the page HTML." });
  });
/** True when a background worker (Inngest) is wired, so a queued run will be picked up. Read per call: it is an environment fact, not state. */
const jobsConfigured = () => !!process.env.INNGEST_EVENT_KEY && !!process.env.INNGEST_SIGNING_KEY;
const startAct = adminAction(P.ingestionRun, { schema: Start }, async (ctx, i) => {
  await enforce("ingestionTrigger", ctx.actor.userId, "Too many ingestion runs started in the last hour.");
  const cap = Math.round(i.capUsd * 1e6);
  assertWithinCap(previewCost({ programmes: i.pages, unchanged: 0, perItemMicroUsd: 15_000, capMicroUsd: cap }));
  const content = i.content?.trim() || undefined;
  // A run with no pasted content has to be fetched by a background worker. Without one it would sit "queued" forever, so say so instead of "Saved".
  if (!content && !jobsConfigured()) throw new AppError("conflict", "Background jobs are not configured on this site, so a run from a URL cannot start. Use Manual paste: paste the page HTML or the CSV and it is processed right away.");
  const job = await getIngestion().startIngestion({ kind: i.kind, url: i.url?.trim() || undefined, admissionPeriodId: i.admissionPeriodId || undefined, content, costCapMicroUsd: cap }, ctx.actor.userId);
  await ctx.write("ingestion.start", { type: "ingestion_job", id: job.id }, { after: { kind: i.kind, cap, status: job.status } }, i.reason);
  return job;
});
export async function startIngestion(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(startAct, fd, "/admin/ingestion", (job) => `/admin/ingestion?run=${job.id}`); }

const Decide = z.object({ itemId: z.string(), decision: z.enum(["approve", "reject", "edit"]), proposed: z.string().optional(), why: z.string().optional(), reason });
const decideAct = adminAction(P.catalogPublish, { schema: Decide, resource: (i) => ({ type: "review_item", id: i.itemId }) }, async (ctx, i) => {
  const ing = getIngestion();
  // Approval records the decision; publishing the resulting edition is a separate manual `catalog.publish` step.
  const r = i.decision === "approve" ? await ing.approve(i.itemId, ctx.actor.userId)
    : i.decision === "reject" ? await ing.reject(i.itemId, ctx.actor.userId, i.why || "rejected")
    : await ing.edit(i.itemId, JSON.parse(i.proposed || "{}"), ctx.actor.userId);
  await ctx.write(`review.${i.decision}`, { type: "review_item", id: i.itemId }, { after: { status: r.status } }, i.reason);
  return r;
});
export async function decideItem(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(decideAct, fd, "/admin/ingestion/review"); }

/** The number the confirmation screen showed. The action counts again and refuses when the two differ. */
const expected = z.coerce.number({ message: "Open the confirmation step first: it shows how many records this affects." }).int().min(0);
function assertStillExpected(now: number, confirmedCount: number, what: string) {
  if (now !== confirmedCount) throw new AppError("conflict", `The review queue changed: this would now accept ${now} ${what}, but you confirmed ${confirmedCount}. Nothing was changed. Reload the page to see the new number, then confirm again.`);
}
const Bulk = z.object({ jobId: z.string().optional(), reason: z.string().min(5, "Reason required"), confirm: confirmed, expected });
const bulkAct = adminAction(P.catalogPublish, { schema: Bulk }, async (ctx, i) => {
  const ing = getIngestion();
  const { accept, refuse } = await previewBulkAccept(i.jobId);
  assertStillExpected(accept.length, i.expected, "items");
  for (const it of accept) await ing.approve(it.id, ctx.actor.userId);
  await ctx.write("review.bulk_accept", { type: "ingestion_job", id: i.jobId || "all" }, { after: { accepted: accept.length, refused: refuse.length } }, i.reason);
  return { accepted: accept.length, refused: refuse.length };
});
export async function bulkAccept(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(bulkAct, fd, "/admin/ingestion/review", (d) => `/admin/ingestion/review?accepted=${d.accepted}&refused=${d.refused}`); }

const BulkNew = z.object({ jobId: z.string().optional(), reason: z.string().min(5, "Reason required"), confirm: confirmed, expected });
const bulkNewAct = adminAction(P.catalogPublish, { schema: BulkNew }, async (ctx, i) => {
  const ing = getIngestion();
  const { accept, refuse } = await previewBulkAcceptNew(i.jobId);
  assertStillExpected(accept.length, i.expected, "new programmes");
  let written = 0, notApplied = 0;
  for (const it of accept) {
    const r = await ing.approve(it.id, ctx.actor.userId);
    if (r.subject.id) written++; else notApplied++;
  }
  await ctx.write("review.bulk_accept_new", { type: "ingestion_job", id: i.jobId || "all" }, { after: { accepted: accept.length, refused: refuse.length, draftsWritten: written, notApplied } }, i.reason);
  return { accepted: accept.length, refused: refuse.length, written, notApplied };
});
export async function bulkAcceptNew(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(bulkNewAct, fd, "/admin/ingestion/review", (d) => `/admin/ingestion/review?acceptedNew=${d.accepted}&refused=${d.refused}&written=${d.written}&notApplied=${d.notApplied}`); }

const PublishAll = z.object({ reason: z.string().min(5, "Reason required"), confirm: confirmed });
const publishAllAct = adminAction(P.catalogPublish, { schema: PublishAll }, async (ctx, i) => {
  const ing = getIngestion();
  if (!ing.publishAllReviewed) throw new AppError("conflict", "Publishing is not available in this mode.");
  const r = await ing.publishAllReviewed(ctx.actor.userId);
  await ctx.write("review.publish_reviewed", { type: "ingestion_job", id: "all" }, { after: { published: r.published.length, skipped: r.skipped.length, editionIds: r.published.slice(0, 200) } }, i.reason);
  return { published: r.published.length, skipped: r.skipped };
});
export async function publishReviewedEditions(_prev: FormState, fd: FormData): Promise<FormState> {
  return runForm(publishAllAct, fd, "/admin/ingestion/review", (d) => `/admin/ingestion/review?published=${d.published}&skipped=${d.skipped.length}${d.skipped.length ? `&why=${encodeURIComponent(d.skipped.slice(0, 5).map((s) => `${s.label}: ${s.reason}`).join(" | "))}` : ""}`);
}
