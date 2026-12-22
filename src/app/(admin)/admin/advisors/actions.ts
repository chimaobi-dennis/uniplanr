"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";

const rt = () => getAdminRuntime();
const sid = z.string().min(1);
const backTo = (fd: FormData) => `/admin/advisors/${fd.get("studentId")}`;

export const assignAdvisor = formAction(adminAction("advisor.assign", { schema: z.object({ studentId: sid, advisorId: z.string().min(1), reason: z.string().optional() }) }, (ctx, i) => rt().advisors.assign(ctx, i)), () => "/admin/advisors");
export const reply = formAction(adminAction("advisor.messages", { schema: z.object({ studentId: sid, body: z.string().trim().min(1).max(5000) }), resource: (i) => ({ type: "student", id: i.studentId }) }, (ctx, i) => rt().advisors.reply(ctx, i)), backTo);
export const addPlanNote = formAction(adminAction("advisor.notes", { schema: z.object({ studentId: sid, body: z.string().trim().min(1).max(5000) }), resource: (i) => ({ type: "student", id: i.studentId }) }, (ctx, i) => rt().advisors.addPlanNote(ctx, i)), backTo);
export const reviewDoc = formAction(adminAction("advisor.documents.review", { schema: z.object({ studentId: sid, docId: sid, state: z.enum(["uploaded", "in_review", "verified", "needs_changes"]), reason: z.string().optional(), comment: z.string().optional() }), resource: (i) => ({ type: "student", id: i.studentId }) }, (ctx, i) => rt().advisors.reviewDoc(ctx, i)), backTo);
export const setMilestone = formAction(adminAction("advisor.notes", { schema: z.object({ studentId: sid, milestone: z.enum(["intake", "documents", "applications", "decisions", "visa"]) }), resource: (i) => ({ type: "student", id: i.studentId }) }, (ctx, i) => rt().advisors.setMilestone(ctx, i)), backTo);
export const revealPortal = formAction(adminAction("advisor.portal_access.reveal", { schema: z.object({ studentId: sid, reason: z.string().trim().min(5) }), resource: (i) => ({ type: "student", id: i.studentId }) }, async (ctx, i) => { await rt().advisors.revealPortalAccess(ctx, i); return true; }), backTo);
export const bulkAssign = formAction(adminAction("advisor.assign", { schema: z.object({
  studentIds: z.preprocess((v) => (Array.isArray(v) ? v : v ? [v] : []), z.array(z.string().min(1)).min(1, "Select at least one student").max(200)),
  advisorId: z.string().min(1), mode: z.enum(["preview", "apply"]), reason: z.string().trim().min(5, "A reason of at least 5 characters is required") }) },
  async (ctx, i) => { const r = await rt().advisors.bulkAssign(ctx, { studentIds: i.studentIds, advisorId: i.advisorId, dryRun: i.mode === "preview" }); await ctx.write("advisors.bulk_assign", { type: "batch", id: `n=${r.count}` }, { after: { dryRun: r.dryRun, count: r.count } }, i.reason); return r; }), () => "/admin/advisors/bulk");
