import { AppError, type PlanKey, type Role } from "@/contracts";
import type { AdminContext } from "../guard";
import { canRole } from "../can";
import { toBase64, toCsv, toPdf, toXlsx, type Cell } from "../exporters";
import type { AdminState } from "../store";
import type * as T from "../types";
import type { ExternalPorts } from "../ports";

export const EXPORT_COLUMNS = ["id", "name", "email", "phone", "role", "plan", "status", "country", "nationality", "intake", "profileCompleteness", "lastActiveAt", "advisorId"] as const;
const PII_COLS = new Set(["email", "phone", "name"]);

const mask = (s: string) => s.replace(/^(.).*(@.*)$/, "$1***$2");
const row = (u: T.AdminUser, col: string): Cell => {
  switch (col) {
    case "role": return u.roles.join("|");
    case "phone": return u.phone ?? "";
    default: return (u as unknown as Record<string, Cell>)[col];
  }
};

export function createUserService(s: AdminState, ext: () => ExternalPorts = () => ({})) {
  const all = () => [...s.users.values()];
  const get = (id: string) => { const u = s.users.get(id) ?? s.staff.get(id); if (!u) throw new AppError("not_found", "User not found"); return u; };

  function filter(f: T.UserFilter): T.AdminUser[] {
    const q = f.q?.trim().toLowerCase();
    return all().filter((u) => u.status !== "deleted" && !u.mergedInto
      && (!q || u.email.includes(q) || u.name.toLowerCase().includes(q) || u.id === q)
      && (!f.role || u.roles.includes(f.role)) && (!f.status || u.status === f.status) && (!f.plan || u.plan === f.plan)
      && (!f.country || u.country === f.country) && (!f.nationality || u.nationality === f.nationality) && (!f.intake || u.intake === f.intake)
      && (f.minCompleteness == null || u.profileCompleteness >= f.minCompleteness) && (!f.activeSince || u.lastActiveAt >= f.activeSince)
      && (!f.advisorId || u.advisorId === f.advisorId) && (f.emailVerified == null || u.emailVerified === f.emailVerified) && (f.phoneVerified == null || u.phoneVerified === f.phoneVerified));
  }

  return {
    list(f: T.UserFilter, cursor?: string, limit = 25): T.UserPage {
      const t0 = performance.now();
      const rows = filter(f).sort((a, b) => (a.lastActiveAt < b.lastActiveAt ? 1 : -1));
      const start = cursor ? Number(cursor) || 0 : 0;
      return { items: rows.slice(start, start + limit), total: rows.length, nextCursor: start + limit < rows.length ? String(start + limit) : null, tookMs: Math.round(performance.now() - t0) };
    },
    get,
    detail(id: string) {
      const user = get(id);
      return {
        user, notes: s.notes.filter((n) => n.userId === id), grants: user.grants,
        payments: s.payments.filter((p) => p.userId === id), gdpr: s.gdpr.filter((g) => g.userId === id),
        assignment: s.assignments.find((a) => a.studentId === id) ?? null,
        impersonations: s.impersonations.filter((i) => i.targetId === id),
      };
    },

    async setPlan(ctx: AdminContext, input: { userId: string; plan: PlanKey; reason: string; until?: string }) {
      const u = get(input.userId); const before = { plan: u.plan };
      await ext().billing?.grantPlanTime?.(u.id, input.plan, 30);
      u.plan = input.plan;
      if (input.plan !== "premium") u.advisorId = null;
      await ctx.write("users.plan.change", { type: "user", id: u.id }, { before, after: { plan: u.plan, until: input.until } }, input.reason);
      return u;
    },
    async grant(ctx: AdminContext, input: { userId: string; kind: T.Grant["kind"]; amount: number; reason: string; plan?: PlanKey }) {
      if (input.amount <= 0 || input.amount > 10_000_000) throw new AppError("validation_failed", "Amount out of range", { details: { field: "amount" } });
      const u = get(input.userId);
      const b = ext().billing;
      if (input.kind === "document_slots") await b?.grantDocumentSlots?.(u.id, input.amount);
      else if (input.kind === "plan_time") await b?.grantPlanTime?.(u.id, input.plan ?? "pro", input.amount);
      const g: T.Grant = { id: `gr_${u.grants.length + 1}_${u.id}`, kind: input.kind, amount: input.amount, unit: input.kind === "plan_time" ? "days" : input.kind === "document_slots" ? "slots" : "microUsd", plan: input.plan, reason: input.reason, by: ctx.actor.userId, at: ctx.at };
      u.grants.push(g);
      await ctx.write("users.grant.create", { type: "user", id: u.id }, { after: g }, input.reason);
      return g;
    },
    async revokeGrant(ctx: AdminContext, input: { userId: string; grantId: string; reason: string }) {
      const g = get(input.userId).grants.find((x) => x.id === input.grantId);
      if (!g || g.revokedAt) throw new AppError("not_found", "Grant not found");
      g.revokedAt = ctx.at;
      await ctx.write("users.grant.revoke", { type: "user", id: input.userId }, { before: { ...g, revokedAt: undefined }, after: g }, input.reason);
    },
    async setStatus(ctx: AdminContext, input: { userId: string; status: "active" | "suspended"; reason: string }) {
      const u = get(input.userId);
      if (u.roles.includes("owner")) throw new AppError("forbidden", "Owners cannot be suspended here");
      const before = { status: u.status }; u.status = input.status;
      if (input.status === "suspended") s.sessionsRevoked.add(u.id);
      await ctx.write(`users.${input.status === "suspended" ? "suspend" : "reactivate"}`, { type: "user", id: u.id }, { before, after: { status: u.status } }, input.reason);
    },
    async forceLogout(ctx: AdminContext, input: { userId: string; reason?: string }) {
      await ext().accounts?.forceLogout?.(get(input.userId).id, input.reason ?? "admin force logout");
      s.sessionsRevoked.add(get(input.userId).id);
      await ctx.write("users.force_logout", { type: "user", id: input.userId });
    },
    async resendVerification(ctx: AdminContext, input: { userId: string }) {
      await ctx.write("users.resend_verification", { type: "user", id: get(input.userId).id });
    },
    /** "Create account for student" becomes an invite link the student sets their own password from. */
    async invite(ctx: AdminContext, input: { email: string; name: string; roles?: Role[] }) {
      const roles = input.roles?.length ? input.roles : (["student"] as Role[]);
      if (roles.some((r) => r !== "student") && !canRole(ctx.actor.roles, "roles.assign")) throw new AppError("forbidden", "Only an owner can invite staff");
      const acc = ext().accounts;
      if (acc?.createInvite) {
        const { inviteUrl } = await acc.createInvite({ email: input.email.toLowerCase(), roles, name: input.name });
        await ctx.write("users.invite", { type: "user", id: input.email.toLowerCase() }, { after: { email: input.email, roles } });
        return { userId: "", link: inviteUrl };
      }
      if ([...s.users.values()].some((u) => u.email === input.email.toLowerCase())) throw new AppError("conflict", "An account with this email already exists");
      const id = `usr_inv_${s.users.size + 1}`;
      const token = Buffer.from(`${id}:${ctx.at}`).toString("base64url");
      s.users.set(id, { id, email: input.email.toLowerCase(), name: input.name, roles: [...new Set<Role>(["student", ...roles])], status: "pending_invite", plan: "free", country: "", nationality: "", intake: "", profileCompleteness: 0, lastActiveAt: ctx.at, createdAt: ctx.at, advisorId: null, emailVerified: false, phoneVerified: false, grants: [] });
      await ctx.write("users.invite", { type: "user", id }, { after: { email: input.email, roles } });
      return { userId: id, link: `/invite/${token}` };
    },
    async merge(ctx: AdminContext, input: { keepId: string; mergeId: string; reason: string }) {
      if (input.keepId === input.mergeId) throw new AppError("validation_failed", "Pick two different accounts");
      const keep = get(input.keepId), dupe = get(input.mergeId);
      keep.grants.push(...dupe.grants); dupe.grants = [];
      for (const p of s.payments) if (p.userId === dupe.id) p.userId = keep.id;
      for (const n of s.notes) if (n.userId === dupe.id) n.userId = keep.id;
      dupe.mergedInto = keep.id; dupe.status = "deleted";
      await ctx.write("users.merge", { type: "user", id: keep.id }, { before: { mergedId: dupe.id }, after: { keepId: keep.id } }, input.reason);
    },
    async addNote(ctx: AdminContext, input: { userId: string; body: string }) {
      get(input.userId);
      const n: T.Note = { id: `note_${s.notes.length + 1}`, userId: input.userId, authorId: ctx.actor.userId, body: input.body, at: ctx.at, internal: true };
      s.notes.push(n);
      await ctx.write("users.note.add", { type: "user", id: input.userId }, { after: { noteId: n.id } });
      return n;
    },
    async changeRoles(ctx: AdminContext, input: { userId: string; roles: Role[]; reason: string }) {
      if (!canRole(ctx.actor.roles, "roles.assign")) throw new AppError("forbidden", "Only an owner can change roles");
      const u = get(input.userId);
      if (input.userId === ctx.actor.userId) throw new AppError("forbidden", "You cannot change your own roles");
      await ext().accounts?.setUserRoles?.(u.id, input.roles, input.reason);
      const before = { roles: [...u.roles] }; u.roles = input.roles;
      await ctx.write("roles.assign", { type: "user", id: u.id }, { before, after: { roles: input.roles } }, input.reason);
    },

    // ───── export (redacted by the caller's permissions) ─────
    async export(ctx: AdminContext, input: { filter: T.UserFilter; columns: string[]; format: T.ExportFormat; reason?: string }): Promise<T.ExportResult> {
      const columns = input.columns.filter((c) => (EXPORT_COLUMNS as readonly string[]).includes(c));
      if (!columns.length) throw new AppError("validation_failed", "Choose at least one column");
      const canPii = canRole(ctx.actor.roles, "users.read_pii");
      const users = filter(input.filter);
      const rows = users.map((u) => columns.map((c) => (PII_COLS.has(c) && !canPii ? (c === "email" ? mask(u.email) : "[redacted]") : row(u, c))));
      await ctx.sensitiveRead("users.export", { type: "user_export", id: `${input.format}:${users.length}` }, input.reason);
      const base = `users-${ctx.at.slice(0, 10)}`;
      if (input.format === "csv") return { filename: `${base}.csv`, mime: "text/csv", body: toCsv(columns, rows), encoding: "utf8", rows: rows.length, columns };
      if (input.format === "xlsx") return { filename: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: toBase64(toXlsx(columns, rows, "Users")), encoding: "base64", rows: rows.length, columns };
      return { filename: `${base}.pdf`, mime: "application/pdf", body: toBase64(toPdf("Uniplanr users", columns, rows)), encoding: "base64", rows: rows.length, columns };
    },

    // ───── segment messaging with dry-run ─────
    resolveSegment(seg: T.Segment, channel: "email" | "in_app" | "sms") {
      const base = all().filter((u) => u.roles.includes("student") && !u.mergedInto && u.status !== "deleted"
        && (!seg.plan || u.plan === seg.plan) && (!seg.country || u.country === seg.country) && (!seg.intake || u.intake === seg.intake) && (!seg.advisorId || u.advisorId === seg.advisorId));
      const suspended = base.filter((u) => u.status === "suspended" || u.status === "pending_invite").length;
      const live = base.filter((u) => u.status === "active");
      // consent proxy: verified email for email, verified phone for SMS; SMS also needs a paid plan.
      const noConsent = live.filter((u) => (channel === "email" ? !u.emailVerified : channel === "sms" ? !u.phoneVerified : false)).length;
      const planGate = channel === "sms" ? live.filter((u) => u.plan === "free").length : 0;
      const recipients = live.filter((u) => (channel === "email" ? u.emailVerified : channel === "sms" ? u.phoneVerified && u.plan !== "free" : true));
      return { recipients, suppressed: { noConsent, planGate, suspended } };
    },
    async sendSegment(ctx: AdminContext, input: { segment: T.Segment; channel: "email" | "in_app" | "sms"; subject: string; body: string; dryRun: boolean; reason: string }): Promise<T.SegmentSendResult> {
      const r = this.resolveSegment(input.segment, input.channel);
      const result: T.SegmentSendResult = { dryRun: input.dryRun, recipients: r.recipients.length, suppressed: r.suppressed, sample: r.recipients.slice(0, 5).map((u) => ({ id: u.id, name: u.name })), channel: input.channel };
      if (!input.dryRun) {
        if (r.recipients.length > 2000) throw new AppError("validation_failed", "Segment too large; split it or ask an owner");
        const id = `camp_${s.campaigns.length + 1}`; result.campaignId = id;
        s.campaigns.push({ id, at: ctx.at, by: ctx.actor.userId, channel: input.channel, recipients: r.recipients.length, subject: input.subject });
        await ctx.write("users.segment.send", { type: "campaign", id }, { after: { segment: input.segment, recipients: r.recipients.length, channel: input.channel } }, input.reason);
      }
      return result;
    },
    /** 1:1 composer. */
    async sendOne(ctx: AdminContext, input: { userId: string; subject: string; body: string }) {
      const u = get(input.userId);
      s.queue.unshift({ id: `q${s.queue.length + 1}`, to: u.email, templateKey: "manual", channel: "email", status: "queued", attempts: 0, at: ctx.at });
      await ctx.write("users.message.send", { type: "user", id: u.id }, { after: { subject: input.subject } });
    },

    // ───── GDPR ─────
    gdprQueue: () => s.gdpr,
    async gdprAdvance(ctx: AdminContext, input: { requestId: string; reason: string }) {
      const r = s.gdpr.find((g) => g.id === input.requestId); if (!r) throw new AppError("not_found", "Request not found");
      // deletes are confirmed twice, by two different people.
      if (r.kind === "delete") {
        if (r.status === "queued") { r.status = "confirmed_once"; r.firstConfirmBy = ctx.actor.userId; }
        else if (r.status === "confirmed_once") {
          if (r.firstConfirmBy === ctx.actor.userId) throw new AppError("forbidden", "A second person must confirm a deletion");
          await ext().accounts?.deleteUser?.(r.userId);
          r.status = "done"; r.confirmedBy = ctx.actor.userId;
          const u = s.users.get(r.userId); if (u) { u.status = "deleted"; u.email = `deleted-${u.id}@invalid`; u.name = "Deleted user"; }
        }
      } else if (r.status === "queued") r.status = "done";
      if (r.kind === "export" && r.status === "done") await ext().accounts?.exportUserData?.(r.userId);
      await ctx.write(`gdpr.${r.kind}.${r.status}`, { type: "gdpr_request", id: r.id }, { after: { status: r.status } }, input.reason);
      return r;
    },

    // ───── impersonation: logged, time-boxed, never owners, never payments ─────
    async startImpersonation(ctx: AdminContext, input: { targetId: string; reason: string; minutes?: number }) {
      const t = get(input.targetId);
      const minutes = Math.min(input.minutes ?? 15, 30);
      const real = await ext().accounts?.startImpersonation?.({ targetUserId: t.id, reason: input.reason, ttlMinutes: minutes });
      const sess: T.ImpersonationSession = { id: `imp_${s.impersonations.length + 1}`, adminId: ctx.actor.userId, targetId: t.id, reason: input.reason, startedAt: ctx.at, expiresAt: real?.expiresAt ?? new Date(Date.parse(ctx.at) + minutes * 60_000).toISOString() };
      s.impersonations.push(sess);
      await ctx.write("users.impersonate.start", { type: "user", id: t.id }, { after: { sessionId: sess.id, expiresAt: sess.expiresAt } }, input.reason);
      return sess;
    },
    async endImpersonation(ctx: AdminContext, input: { sessionId: string }) {
      const sess = s.impersonations.find((i) => i.id === input.sessionId && i.adminId === ctx.actor.userId);
      if (!sess) throw new AppError("not_found", "Session not found");
      await ext().accounts?.endImpersonation?.();
      sess.endedAt = ctx.at;
      await ctx.write("users.impersonate.end", { type: "user", id: sess.targetId }, { after: { sessionId: sess.id } });
    },
    activeImpersonation(adminId: string, at: string) { return s.impersonations.find((i) => i.adminId === adminId && !i.endedAt && i.expiresAt > at) ?? null; },
  };
}
export type UserService = ReturnType<typeof createUserService>;
