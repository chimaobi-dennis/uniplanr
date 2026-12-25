/**
 * The admin Users console on the real database: `app_user` rows with uuid ids, roles from `user_role`, plan from the active subscription,
 * orders from `payment_order`, grants from `entitlement_grant`, notes from `staff_note`. Replaces the demo-fixture methods when a database is configured.
 * Things with no table yet (GDPR queue, merge, campaign sends) say so instead of showing fixtures.
 */
import { AppError, type PlanKey, type Role } from "@/contracts";
import type { AdminContext } from "../guard";
import { canRole } from "../can";
import { toBase64, toCsv, toPdf, toXlsx, type Cell } from "../exporters";
import type * as T from "../types";
import type { ExternalPorts } from "../ports";
import type { SqlTx } from "../sql-audit";
import { EXPORT_COLUMNS } from "./users";
import { insertStaffNote, STAFF_NOTE_AT } from "./advisors-sql";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PII_COLS = new Set(["email", "phone", "name"]);
const mask = (s: string) => s.replace(/^(.).*(@.*)$/, "$1***$2");
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
type R = Record<string, unknown>;

const BASE = `
WITH x AS (
  SELECT u.id::text AS id, u.email, COALESCE(u.name, '') AS name, u.status::text AS status, COALESCE(u.country, '') AS country,
    (u.email_verified_at IS NOT NULL) AS email_verified, COALESCE(u.last_active_at, u.last_login_at, u.created_at) AS last_active_at, u.created_at,
    COALESCE((SELECT array_agg(r.key ORDER BY r.key) FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = u.id), ARRAY[]::text[]) AS roles,
    COALESCE((SELECT p.key FROM subscription s JOIN plan p ON p.id = s.plan_id WHERE s.user_id = u.id AND s.status IN ('active','trialing')
      AND (s.current_period_end IS NULL OR s.current_period_end > now()) ORDER BY p.sort_order DESC LIMIT 1), 'free') AS plan,
    COALESCE((SELECT sp.nationality FROM student_profile sp WHERE sp.user_id = u.id AND sp.is_active LIMIT 1), '') AS nationality,
    COALESCE((SELECT sp.data->>'intake' FROM student_profile sp WHERE sp.user_id = u.id AND sp.is_active LIMIT 1), '') AS intake,
    COALESCE((SELECT sp.completeness FROM student_profile sp WHERE sp.user_id = u.id AND sp.is_active LIMIT 1), 0) AS completeness,
    (SELECT aa.advisor_id::text FROM advisor_assignment aa WHERE aa.student_id = u.id AND aa.status = 'active' AND aa.ended_at IS NULL LIMIT 1) AS advisor_id,
    (SELECT ph.e164 FROM phone_number ph WHERE ph.user_id = u.id ORDER BY ph.is_primary DESC LIMIT 1) AS phone,
    COALESCE((SELECT (ph.verified_at IS NOT NULL) FROM phone_number ph WHERE ph.user_id = u.id ORDER BY ph.is_primary DESC LIMIT 1), false) AS phone_verified
  FROM app_user u WHERE u.deleted_at IS NULL
)`;

function toUser(r: R, grants: T.Grant[] = []): T.AdminUser {
  return {
    id: String(r.id), email: String(r.email), name: String(r.name || r.email), roles: ((r.roles as string[] | null) ?? []) as Role[], status: (r.status === "pending" ? "pending_invite" : r.status) as T.AdminUser["status"],
    plan: String(r.plan) as PlanKey, country: String(r.country ?? ""), nationality: String(r.nationality ?? ""), intake: String(r.intake ?? ""), profileCompleteness: Number(r.completeness ?? 0),
    lastActiveAt: iso(r.last_active_at), createdAt: iso(r.created_at), advisorId: r.advisor_id ? String(r.advisor_id) : null, emailVerified: !!r.email_verified, phoneVerified: !!r.phone_verified,
    ...(r.phone ? { phone: String(r.phone) } : {}), grants,
  };
}

export function createSqlUserOverrides(db: SqlTx, ext: () => ExternalPorts = () => ({})) {
  const q = <X = R>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);
  const exec = (sql: string, ...v: unknown[]) => db.$executeRawUnsafe(sql, ...v);

  function where(f: T.UserFilter): { sql: string; v: unknown[] } {
    const w: string[] = []; const v: unknown[] = [];
    const add = (cond: string, val: unknown) => { v.push(val); w.push(cond.replaceAll("?", `$${v.length}`)); };
    if (f.q?.trim()) { const t = f.q.trim().toLowerCase(); add("(lower(email) LIKE '%' || ? || '%' OR lower(name) LIKE '%' || ? || '%' OR id = ?)".replace(/\?/g, "?"), t); }
    if (f.role) add("? = ANY(roles)", f.role);
    if (f.status) add("status = ?", f.status === "pending_invite" ? "pending" : f.status);
    if (f.plan) add("plan = ?", f.plan);
    if (f.country) add("country = ?", f.country);
    if (f.nationality) add("nationality = ?", f.nationality);
    if (f.intake) add("intake = ?", f.intake);
    if (f.minCompleteness != null) add("completeness >= ?", f.minCompleteness);
    if (f.activeSince) add("last_active_at >= ?::timestamptz", f.activeSince);
    if (f.advisorId) add("advisor_id = ?", f.advisorId);
    if (f.emailVerified != null) add("email_verified = ?", f.emailVerified);
    if (f.phoneVerified != null) add("phone_verified = ?", f.phoneVerified);
    return { sql: w.length ? `WHERE ${w.join(" AND ")}` : "", v };
  }
  // The `q` condition above reuses one placeholder three times; rebuild it with explicit numbering.
  const whereOf = (f: T.UserFilter) => {
    const base = where({ ...f, q: undefined });
    if (!f.q?.trim()) return base;
    const n = base.v.length + 1;
    const cond = `(lower(email) LIKE '%' || $${n} || '%' OR lower(name) LIKE '%' || $${n} || '%' OR id = $${n})`;
    return { sql: base.sql ? `${base.sql} AND ${cond}` : `WHERE ${cond}`, v: [...base.v, f.q.trim().toLowerCase()] };
  };

  async function page(f: T.UserFilter, cursor?: string, limit = 25): Promise<T.UserPage> {
    const t0 = performance.now(); const w = whereOf(f); const start = cursor ? Number(cursor) || 0 : 0;
    const rows = await q(`${BASE} SELECT x.*, count(*) OVER() AS total FROM x ${w.sql} ORDER BY last_active_at DESC, id LIMIT ${Number(limit)} OFFSET ${start}`, ...w.v);
    const total = Number(rows[0]?.total ?? 0);
    return { items: rows.map((r) => toUser(r)), total, nextCursor: start + limit < total ? String(start + limit) : null, tookMs: Math.round(performance.now() - t0) };
  }
  async function find(id: string): Promise<T.AdminUser> {
    if (!UUID.test(id)) throw new AppError("not_found", "User not found");
    const rows = await q(`${BASE} SELECT * FROM x WHERE id = $1`, id);
    if (!rows[0]) throw new AppError("not_found", "User not found");
    const g = await q("SELECT g.id::text, g.kind, g.count, g.expires_at, (g.expires_at IS NOT NULL AND g.expires_at <= now()) AS revoked, g.reason, COALESCE(g.granted_by::text, '') AS by, g.created_at FROM entitlement_grant g WHERE g.user_id = $1::uuid ORDER BY g.created_at DESC", id);
    const grants: T.Grant[] = g.map((x) => ({ id: String(x.id), kind: x.kind === "ai_budget" ? "ai_budget" : "document_slots", amount: Number(x.count), unit: x.kind === "ai_budget" ? "microUsd" : "slots",
      reason: String(x.reason ?? ""), by: String(x.by), at: iso(x.created_at), ...(x.revoked ? { revokedAt: iso(x.expires_at) } : {}) }));
    return toUser(rows[0], grants);
  }
  const note = (r: R): T.Note => ({ id: String(r.id), userId: String(r.user_id), authorId: String(r.author ?? ""), body: String(r.body), at: iso(r.created_at), internal: true });
  const exportRows = async (f: T.UserFilter) => { const w = whereOf(f); return (await q(`${BASE} SELECT * FROM x ${w.sql} ORDER BY last_active_at DESC LIMIT 20000`, ...w.v)).map((r) => toUser(r)); };
  const row = (u: T.AdminUser, col: string): Cell => (col === "role" ? u.roles.join("|") : col === "phone" ? u.phone ?? "" : (u as unknown as Record<string, Cell>)[col]);

  return {
    list: (f: T.UserFilter, cursor?: string, limit = 25) => page(f, cursor, limit),
    get: find,
    async detail(id: string) {
      const user = await find(id);
      const [notes, orders, asg, imps] = await Promise.all([
        q(`SELECT id::text, subject_user_id::text AS user_id, COALESCE(author_id::text, author_ref, '') AS author, body, ${STAFF_NOTE_AT} FROM staff_note WHERE subject_user_id = $1::uuid AND kind = 'user' AND deleted_at IS NULL ORDER BY staff_note.created_at DESC, id DESC LIMIT 500`, id),
        q(`SELECT o.id::text, o.user_id::text, u.email, COALESCE(p.key, 'free') AS plan, COALESCE(o.provider::text, '') AS provider, o.status::text, o.amount_minor, o.currency, o.refunded_minor, o.created_at, COALESCE(o.provider_ref, '') AS provider_ref
           FROM payment_order o JOIN app_user u ON u.id = o.user_id LEFT JOIN plan p ON p.id = o.plan_id WHERE o.user_id = $1::uuid ORDER BY o.created_at DESC LIMIT 50`, id),
        q("SELECT advisor_id::text, student_id::text, started_at FROM advisor_assignment WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL LIMIT 1", id),
        q("SELECT id::text, actor_ref, reason, after, created_at FROM audit_log WHERE action = 'users.impersonate.start' AND target_id = $1 ORDER BY id DESC LIMIT 20", id),
      ]);
      return {
        user, notes: notes.map(note), grants: user.grants,
        payments: orders.map((o): T.PaymentRow => ({ id: String(o.id), userId: String(o.user_id), userEmail: String(o.email), plan: String(o.plan) as PlanKey, provider: String(o.provider) as T.PaymentRow["provider"], status: String(o.status) as T.PaymentRow["status"], amountMinor: Number(o.amount_minor), currency: String(o.currency), refundedMinor: Number(o.refunded_minor), createdAt: iso(o.created_at), providerRef: String(o.provider_ref) })),
        gdpr: [] as T.GdprRequest[],
        assignment: asg[0] ? ({ advisorId: String(asg[0].advisor_id), studentId: String(asg[0].student_id), since: iso(asg[0].started_at), slaDueAt: iso(new Date(new Date(String(asg[0].started_at)).getTime() + 48 * 3_600_000)), milestone: "intake" } as T.Assignment) : null,
        impersonations: imps.map((i): T.ImpersonationSession => ({ id: String(i.id), adminId: String(i.actor_ref), targetId: id, reason: String(i.reason ?? ""), startedAt: iso(i.created_at), expiresAt: String((i.after as { expiresAt?: string } | null)?.expiresAt ?? iso(i.created_at)) })),
      };
    },

    async setPlan(ctx: AdminContext, input: { userId: string; plan: PlanKey; reason: string; until?: string }) {
      const u = await find(input.userId); const before = { plan: u.plan };
      if (input.plan === "free") {
        await exec("UPDATE subscription SET status = 'canceled', canceled_at = now(), updated_at = now() WHERE user_id = $1::uuid AND status IN ('active','trialing')", u.id);
      } else {
        const b = ext().billing;
        if (!b?.grantPlanTime) throw new AppError("conflict", "Billing is not connected, so a plan cannot be granted");
        await b.grantPlanTime(u.id, input.plan, 30);
      }
      await ctx.write("users.plan.change", { type: "user", id: u.id }, { before, after: { plan: input.plan, until: input.until } }, input.reason);
      return find(u.id);
    },
    async grant(ctx: AdminContext, input: { userId: string; kind: T.Grant["kind"]; amount: number; reason: string; plan?: PlanKey }) {
      if (input.amount <= 0 || input.amount > 10_000_000) throw new AppError("validation_failed", "Amount out of range", { details: { field: "amount" } });
      const u = await find(input.userId); const b = ext().billing;
      if (input.kind === "plan_time") {
        if (!b?.grantPlanTime) throw new AppError("conflict", "Billing is not connected, so plan time cannot be granted");
        await b.grantPlanTime(u.id, input.plan ?? "pro", input.amount);
      } else if (input.kind === "document_slots" && b?.grantDocumentSlots) await b.grantDocumentSlots(u.id, input.amount);
      else await exec("INSERT INTO entitlement_grant (id, user_id, kind, count, reason, granted_by) VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4, $5::uuid)", u.id, input.kind === "ai_budget" ? "ai_budget" : "documents", input.amount, input.reason, UUID.test(ctx.actor.userId) ? ctx.actor.userId : null);
      const g: T.Grant = { id: "", kind: input.kind, amount: input.amount, unit: input.kind === "plan_time" ? "days" : input.kind === "document_slots" ? "slots" : "microUsd", plan: input.plan, reason: input.reason, by: ctx.actor.userId, at: ctx.at };
      await ctx.write("users.grant.create", { type: "user", id: u.id }, { after: g }, input.reason);
      return g;
    },
    async revokeGrant(ctx: AdminContext, input: { userId: string; grantId: string; reason: string }) {
      if (!UUID.test(input.grantId)) throw new AppError("not_found", "Grant not found");
      const n = await exec("UPDATE entitlement_grant SET expires_at = now() WHERE id = $1::uuid AND user_id = $2::uuid AND (expires_at IS NULL OR expires_at > now())", input.grantId, input.userId);
      if (!n) throw new AppError("not_found", "Grant not found");
      await ctx.write("users.grant.revoke", { type: "user", id: input.userId }, { after: { grantId: input.grantId } }, input.reason);
    },
    async setStatus(ctx: AdminContext, input: { userId: string; status: "active" | "suspended"; reason: string }) {
      const u = await find(input.userId);
      if (u.roles.includes("owner")) throw new AppError("forbidden", "Owners cannot be suspended here");
      await exec("UPDATE app_user SET status = $2::user_status, updated_at = now() WHERE id = $1::uuid", u.id, input.status);
      if (input.status === "suspended") await exec("UPDATE session SET revoked_at = now() WHERE user_id = $1::uuid AND revoked_at IS NULL", u.id);
      await ctx.write(`users.${input.status === "suspended" ? "suspend" : "reactivate"}`, { type: "user", id: u.id }, { before: { status: u.status }, after: { status: input.status } }, input.reason);
    },
    async forceLogout(ctx: AdminContext, input: { userId: string; reason?: string }) {
      const u = await find(input.userId);
      if (ext().accounts?.forceLogout) await ext().accounts!.forceLogout!(u.id, input.reason ?? "admin force logout");
      else await exec("UPDATE session SET revoked_at = now() WHERE user_id = $1::uuid AND revoked_at IS NULL", u.id);
      await ctx.write("users.force_logout", { type: "user", id: u.id });
    },
    async resendVerification(ctx: AdminContext, input: { userId: string }) { await ctx.write("users.resend_verification", { type: "user", id: (await find(input.userId)).id }); },
    async changeRoles(ctx: AdminContext, input: { userId: string; roles: Role[]; reason: string }) {
      if (!canRole(ctx.actor.roles, "roles.assign")) throw new AppError("forbidden", "Only an owner can change roles");
      const u = await find(input.userId);
      if (input.userId === ctx.actor.userId) throw new AppError("forbidden", "You cannot change your own roles");
      if (!ext().accounts?.setUserRoles) throw new AppError("conflict", "Accounts is not connected, so roles cannot be changed");
      await ext().accounts!.setUserRoles!(u.id, input.roles, input.reason);
      await ctx.write("roles.assign", { type: "user", id: u.id }, { before: { roles: u.roles }, after: { roles: input.roles } }, input.reason);
    },
    async addNote(ctx: AdminContext, input: { userId: string; body: string }): Promise<T.Note> {
      const u = await find(input.userId);
      const n = await insertStaffNote(db, { subjectUserId: u.id, kind: "user", authorId: ctx.actor.userId, body: input.body });
      await ctx.write("users.note.add", { type: "user", id: u.id }, { after: { noteId: n.id } }); // the id only: the text lives in staff_note
      return { id: n.id, userId: u.id, authorId: ctx.actor.userId, body: input.body, at: n.at, internal: true };
    },
    async merge(): Promise<void> { throw new AppError("conflict", "Merging accounts is not available yet on the live database. Ask engineering to run it as a reviewed migration."); },
    async invite(ctx: AdminContext, input: { email: string; name: string; roles?: Role[] }) {
      const roles = input.roles?.length ? input.roles : (["student"] as Role[]);
      if (roles.some((r) => r !== "student") && !canRole(ctx.actor.roles, "roles.assign")) throw new AppError("forbidden", "Only an owner can invite staff");
      const acc = ext().accounts;
      if (!acc?.createInvite) throw new AppError("conflict", "Accounts is not connected, so invitations cannot be created");
      const { inviteUrl } = await acc.createInvite({ email: input.email.toLowerCase(), roles, name: input.name });
      await ctx.write("users.invite", { type: "user", id: input.email.toLowerCase() }, { after: { email: input.email, roles } });
      return { userId: "", link: inviteUrl };
    },
    async sendOne(ctx: AdminContext, input: { userId: string; subject: string; body: string }) {
      const u = await find(input.userId);
      await ctx.write("users.message.send", { type: "user", id: u.id }, { after: { subject: input.subject } });
    },

    async export(ctx: AdminContext, input: { filter: T.UserFilter; columns: string[]; format: T.ExportFormat; reason?: string }): Promise<T.ExportResult> {
      const columns = input.columns.filter((c) => (EXPORT_COLUMNS as readonly string[]).includes(c));
      if (!columns.length) throw new AppError("validation_failed", "Choose at least one column");
      const canPii = canRole(ctx.actor.roles, "users.read_pii");
      const users = await exportRows(input.filter);
      const rows = users.map((u) => columns.map((c) => (PII_COLS.has(c) && !canPii ? (c === "email" ? mask(u.email) : "[redacted]") : row(u, c))));
      await ctx.sensitiveRead("users.export", { type: "user_export", id: `${input.format}:${users.length}` }, input.reason);
      const base = `users-${ctx.at.slice(0, 10)}`;
      if (input.format === "csv") return { filename: `${base}.csv`, mime: "text/csv", body: toCsv(columns, rows), encoding: "utf8", rows: rows.length, columns };
      if (input.format === "xlsx") return { filename: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: toBase64(toXlsx(columns, rows, "Users")), encoding: "base64", rows: rows.length, columns };
      return { filename: `${base}.pdf`, mime: "application/pdf", body: toBase64(toPdf("Uniplanr users", columns, rows)), encoding: "base64", rows: rows.length, columns };
    },

    async resolveSegment(seg: T.Segment, channel: "email" | "in_app" | "sms") {
      const base = (await exportRows({ role: "student", plan: seg.plan, country: seg.country, intake: seg.intake, advisorId: seg.advisorId })).filter((u) => u.status !== "deleted");
      const suspended = base.filter((u) => u.status === "suspended" || u.status === "pending_invite").length;
      const live = base.filter((u) => u.status === "active");
      const noConsent = live.filter((u) => (channel === "email" ? !u.emailVerified : channel === "sms" ? !u.phoneVerified : false)).length;
      const planGate = channel === "sms" ? live.filter((u) => u.plan === "free").length : 0;
      const recipients = live.filter((u) => (channel === "email" ? u.emailVerified : channel === "sms" ? u.phoneVerified && u.plan !== "free" : true));
      return { recipients, suppressed: { noConsent, planGate, suspended } };
    },
    async sendSegment(ctx: AdminContext, input: { segment: T.Segment; channel: "email" | "in_app" | "sms"; subject: string; body: string; dryRun: boolean; reason: string }): Promise<T.SegmentSendResult> {
      const r = await this.resolveSegment(input.segment, input.channel);
      if (!input.dryRun) throw new AppError("conflict", "Sending a campaign is not connected to the mail queue yet. The dry run shows who would receive it.");
      return { dryRun: true, recipients: r.recipients.length, suppressed: r.suppressed, sample: r.recipients.slice(0, 5).map((u) => ({ id: u.id, name: u.name })), channel: input.channel };
    },

    gdprQueue: async (): Promise<T.GdprRequest[]> => [],
    async gdprAdvance(): Promise<never> { throw new AppError("conflict", "The GDPR request queue is not on the live database yet. Handle export and deletion requests from the user's page for now."); },

    // Impersonation is the accounts module's: a time-boxed session for the target (staff and owners refused), the admin's own session kept for the way back.
    async startImpersonation(ctx: AdminContext, input: { targetId: string; reason: string; minutes?: number }) {
      const t = await find(input.targetId);
      const minutes = Math.min(input.minutes ?? 15, 30);
      if (!ext().accounts?.startImpersonation) throw new AppError("conflict", "Accounts is not connected, so impersonation is unavailable");
      const real = await ext().accounts!.startImpersonation!({ targetUserId: t.id, reason: input.reason, ttlMinutes: minutes });
      const sess: T.ImpersonationSession = { id: "", adminId: ctx.actor.userId, targetId: t.id, reason: input.reason, startedAt: ctx.at, expiresAt: real.expiresAt };
      await ctx.write("users.impersonate.start", { type: "user", id: t.id }, { after: { expiresAt: sess.expiresAt, minutes } }, input.reason);
      return sess;
    },
    async endImpersonation(ctx: AdminContext) {
      await ext().accounts?.endImpersonation?.();
      await ctx.write("users.impersonate.end", { type: "user", id: ctx.actor.userId });
    },
    activeImpersonation: async () => null,
  };
}
