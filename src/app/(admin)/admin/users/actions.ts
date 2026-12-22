"use server";
import { z } from "zod";
import { adminAction } from "@/modules/admin";
import { getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";

const back = (fd: FormData) => `/admin/users/${fd.get("userId")}`;
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
const id = z.string().min(1);
const rt = () => getAdminRuntime();

export const changePlan = formAction(adminAction("users.entitlements.edit", { schema: z.object({ userId: id, plan: z.enum(["free", "pro", "premium"]), reason }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.setPlan(ctx, i)), back);
export const grant = formAction(adminAction("users.grants.create", { schema: z.object({ userId: id, kind: z.enum(["plan_time", "document_slots", "ai_budget"]), amount: z.coerce.number().int().positive(), reason }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.grant(ctx, i)), back);
export const revokeGrant = formAction(adminAction("users.grants.create", { schema: z.object({ userId: id, grantId: id, reason }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.revokeGrant(ctx, i)), back);
export const setStatus = formAction(adminAction("users.suspend", { schema: z.object({ userId: id, status: z.enum(["active", "suspended"]), reason }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.setStatus(ctx, i)), back);
export const forceLogout = formAction(adminAction("users.force_logout", { schema: z.object({ userId: id }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.forceLogout(ctx, i)), back);
export const addNote = formAction(adminAction("users.notes", { schema: z.object({ userId: id, body: z.string().trim().min(1).max(4000) }), resource: (i) => ({ type: "student", id: i.userId }) }, (ctx, i) => rt().users.addNote(ctx, i)), back);
export const mergeUsers = formAction(adminAction("users.merge", { schema: z.object({ userId: id, mergeId: id, reason }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.merge(ctx, { keepId: i.userId, mergeId: i.mergeId, reason: i.reason })), back);
export const impersonate = formAction(adminAction("users.impersonate", { schema: z.object({ userId: id, reason, minutes: z.coerce.number().int().min(1).max(30).default(15) }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.startImpersonation(ctx, { targetId: i.userId, reason: i.reason, minutes: i.minutes })), () => "/dashboard"); // the browser now holds the person's session; the banner offers the way back
export const sendOne = formAction(adminAction("users.message", { schema: z.object({ userId: id, subject: z.string().min(1).max(200), body: z.string().min(1).max(10000) }), resource: (i) => ({ type: "user", id: i.userId }) }, (ctx, i) => rt().users.sendOne(ctx, i)), back);
export const inviteUser = formAction(adminAction("users.invite", { schema: z.object({ email: z.email(), name: z.string().min(1).max(120) }) }, (ctx, i) => rt().users.invite(ctx, i)), () => "/admin/users");
export const gdprAdvance = formAction(adminAction("users.gdpr.execute", { schema: z.object({ requestId: id, reason }) }, (ctx, i) => rt().users.gdprAdvance(ctx, i)), () => "/admin/users/gdpr");
export const segmentSend = formAction(adminAction("users.bulk_message", { schema: z.object({
  channel: z.enum(["email", "in_app", "sms"]), plan: z.enum(["free", "pro", "premium"]).optional().or(z.literal("").transform(() => undefined)), country: z.string().optional().transform((v) => v || undefined),
  subject: z.string().max(200).default(""), body: z.string().min(1), mode: z.enum(["dry", "send"]), reason,
}) }, (ctx, i) => rt().users.sendSegment(ctx, { segment: { plan: i.plan, country: i.country }, channel: i.channel, subject: i.subject, body: i.body, dryRun: i.mode === "dry", reason: i.reason })), (fd) => `/admin/users/segments?mode=${fd.get("mode")}&plan=${fd.get("plan") ?? ""}&country=${fd.get("country") ?? ""}&channel=${fd.get("channel")}`);
