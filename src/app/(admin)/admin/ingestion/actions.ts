"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { getIngestion } from "@/modules/ingestion";
import { adminAction } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { runForm } from "../catalog/_lib/run";
import { assertWithinCap, previewCost, selectBulkAccept } from "../catalog/_lib/rollforward";

const reason = z.string().optional();
const Start = z.object({ kind: z.enum(["portal_listing", "university_page", "si_pdf", "csv", "manual_html"]), url: z.string().url().optional().or(z.literal("")), admissionPeriodId: z.string().optional(), content: z.string().optional(), capUsd: z.coerce.number().positive().default(25), pages: z.coerce.number().int().default(1), reason });
const startAct = adminAction(P.ingestionRun, { schema: Start }, async (ctx, i) => {
  const cap = Math.round(i.capUsd * 1e6);
  assertWithinCap(previewCost({ programmes: i.pages, unchanged: 0, perItemMicroUsd: 15_000, capMicroUsd: cap }));
  const job = await getIngestion().startIngestion({ kind: i.kind, url: i.url || undefined, admissionPeriodId: i.admissionPeriodId || undefined, content: i.content, costCapMicroUsd: cap }, ctx.actor.userId);
  await ctx.write("ingestion.start", { type: "ingestion_job", id: job.id }, { after: { kind: i.kind, cap } }, i.reason);
  return job;
});
export async function startIngestion(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(startAct, fd, "/admin/ingestion"); }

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

const Bulk = z.object({ jobId: z.string().optional(), reason: z.string().min(5, "Reason required") });
const bulkAct = adminAction(P.catalogPublish, { schema: Bulk }, async (ctx, i) => {
  const ing = getIngestion();
  const { items } = await ing.listReviewItems({ jobId: i.jobId || undefined, status: "pending" }, { limit: 200 });
  const { accept, refuse } = selectBulkAccept(items);
  for (const it of accept) await ing.approve(it.id, ctx.actor.userId);
  await ctx.write("review.bulk_accept", { type: "ingestion_job", id: i.jobId || "all" }, { after: { accepted: accept.length, refused: refuse.length } }, i.reason);
  return { accepted: accept.length, refused: refuse.length };
});
export async function bulkAccept(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(bulkAct, fd, "/admin/ingestion/review", (d) => `/admin/ingestion/review?accepted=${d.accepted}&refused=${d.refused}`); }
