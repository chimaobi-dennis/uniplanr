/**
 * The advisor workspace on the real database: `advisor_assignment` (with the milestone), `thread` and `thread_message`, `portal_access`, plan notes in `staff_note`.
 * Document review goes through the documents module's advisor API (that is where review state lives); with no documents port it says so instead of showing fixtures.
 * Reading a shared portal login needs the vault: without one the reveal is refused, never faked.
 */
import { AppError } from "@/contracts";
import type { AdminContext } from "../guard";
import type { ExternalPorts } from "../ports";
import type { SqlTx } from "../sql-audit";
import type * as T from "../types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
/** A student message that nobody answered within this many hours counts against the advisor's SLA. */
export const ADVISOR_SLA_HOURS = 48;
type R = Record<string, unknown>;
type UsersPort = { list(f: T.UserFilter, cursor?: string, limit?: number): Promise<T.UserPage> | T.UserPage; get(id: string): Promise<T.AdminUser> | T.AdminUser };

export function createSqlAdvisorOverrides(db: SqlTx, users: () => UsersPort, ext: () => ExternalPorts = () => ({})) {
  const q = <X = R>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);
  const exec = (sql: string, ...v: unknown[]) => db.$executeRawUnsafe(sql, ...v);
  const asUuid = (id: string, what: string) => { if (!UUID.test(id)) throw new AppError("not_found", `${what} not found`); return id; };

  const advisors = async (): Promise<T.AdminUser[]> => (await users().list({ role: "advisor" }, undefined, 200)).items;
  const loads = async () => {
    const rows = await q<{ advisor_id: string; n: number }>("SELECT advisor_id::text, count(*)::int AS n FROM advisor_assignment WHERE status = 'active' AND ended_at IS NULL GROUP BY 1");
    return new Map(rows.map((r) => [r.advisor_id, Number(r.n)]));
  };
  /** Oldest student message with no later advisor message, per student: its age drives the SLA. */
  const SLA_CTE = `unanswered AS (
    SELECT t.student_id, min(m.created_at) AS since FROM thread t JOIN thread_message m ON m.thread_id = t.id
    WHERE m.sender_role = 'student' AND m.created_at > COALESCE((SELECT max(m2.created_at) FROM thread_message m2 WHERE m2.thread_id = t.id AND m2.sender_role = 'advisor'), 'epoch'::timestamptz)
    GROUP BY t.student_id)`;
  const slaOf = (since: unknown) => (since ? new Date(Date.parse(iso(since)) + ADVISOR_SLA_HOURS * 3_600_000).toISOString() : null);

  async function assignmentRows(where: string, ...v: unknown[]) {
    const rows = await q(`WITH ${SLA_CTE} SELECT a.advisor_id::text, a.student_id::text, a.started_at, a.milestone, u.since FROM advisor_assignment a LEFT JOIN unanswered u ON u.student_id = a.student_id
      WHERE a.status = 'active' AND a.ended_at IS NULL ${where} ORDER BY a.started_at DESC LIMIT 500`, ...v);
    return Promise.all(rows.map(async (r) => ({ advisorId: String(r.advisor_id), studentId: String(r.student_id), since: iso(r.started_at), slaDueAt: slaOf(r.since), milestone: String(r.milestone) as T.Assignment["milestone"], student: await users().get(String(r.student_id)) })));
  }
  const assignedAdvisorOf = async (studentId: string) => (await q<{ advisor_id: string }>("SELECT advisor_id::text FROM advisor_assignment WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL LIMIT 1", asUuid(studentId, "Student")))[0]?.advisor_id ?? null;

  const svc = {
    source: "real" as const,
    docsAvailable: () => !!ext().documents?.advisorList,
    advisors,
    async workload() {
      const [list, n, overdue] = await Promise.all([advisors(), loads(),
        q<{ advisor_id: string; n: number }>(`WITH ${SLA_CTE} SELECT a.advisor_id::text, count(*)::int AS n FROM advisor_assignment a JOIN unanswered u ON u.student_id = a.student_id
          WHERE a.status = 'active' AND a.ended_at IS NULL AND u.since < now() - make_interval(hours => ${ADVISOR_SLA_HOURS}) GROUP BY 1`)]);
      const od = new Map(overdue.map((r) => [r.advisor_id, Number(r.n)]));
      return list.map((a) => ({ advisor: a, assigned: n.get(a.id) ?? 0, overdue: od.get(a.id) ?? 0 }));
    },
    assignedTo: (advisorId: string) => (UUID.test(advisorId) ? assignmentRows("AND a.advisor_id = $1::uuid", advisorId) : Promise.resolve([])),
    all: () => assignmentRows(""),
    async unassignedPremium() { return (await users().list({ plan: "premium" }, undefined, 200)).items.filter((u) => !u.advisorId); },

    async assign(ctx: AdminContext, input: { studentId: string; advisorId: string | "auto"; reason?: string }) {
      const st = await users().get(asUuid(input.studentId, "Student"));
      let advisorId = input.advisorId;
      if (advisorId === "auto") {
        const [list, n] = await Promise.all([advisors(), loads()]);
        const pick = [...list].sort((a, b) => (n.get(a.id) ?? 0) - (n.get(b.id) ?? 0))[0];
        if (!pick) throw new AppError("conflict", "There are no advisors to assign");
        advisorId = pick.id;
      }
      const adv = await Promise.resolve(users().get(asUuid(advisorId, "Advisor"))).catch(() => null);
      if (!adv?.roles.includes("advisor")) throw new AppError("validation_failed", "Not an advisor");
      const prev = (await q<{ advisor_id: string; milestone: string }>("SELECT advisor_id::text, milestone FROM advisor_assignment WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL LIMIT 1", st.id))[0];
      if (prev?.advisor_id === advisorId) return;
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("UPDATE advisor_assignment SET status = 'ended', ended_at = now() WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL", st.id);
        await tx.$executeRawUnsafe("INSERT INTO advisor_assignment (id, student_id, advisor_id, status, assigned_by, milestone) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'active', $3::uuid, $4)",
          st.id, advisorId, UUID.test(ctx.actor.userId) ? ctx.actor.userId : null, prev?.milestone ?? "intake");
        // Reassigning the advisor deletes shared portal access: the new advisor never inherits the student's login.
        if (prev) await tx.$executeRawUnsafe("UPDATE portal_access SET revoked_at = now() WHERE student_id = $1::uuid AND revoked_at IS NULL", st.id);
      });
      await ctx.write("advisors.assign", { type: "student", id: st.id }, { before: { advisorId: prev?.advisor_id }, after: { advisorId } }, input.reason);
    },
    async bulkAssign(ctx: AdminContext, input: { studentIds: string[]; advisorId: string | "auto"; dryRun: boolean }) {
      if (input.dryRun) return { dryRun: true, count: input.studentIds.length };
      for (const id of input.studentIds) await svc.assign(ctx, { studentId: id, advisorId: input.advisorId });
      return { dryRun: false, count: input.studentIds.length };
    },

    async thread(studentId: string): Promise<T.ThreadMessage[]> {
      if (!UUID.test(studentId)) return [];
      const rows = await q(`SELECT m.id::text, t.student_id::text, m.sender_role::text AS role, COALESCE(m.sender_id::text, '') AS sender, m.body, m.created_at, m.read_by_advisor_at
        FROM thread_message m JOIN thread t ON t.id = m.thread_id WHERE t.student_id = $1::uuid ORDER BY m.created_at, m.id LIMIT 500`, studentId);
      return rows.map((r) => ({ id: String(r.id), studentId: String(r.student_id), from: r.role === "student" ? "student" as const : "advisor" as const, fromId: String(r.sender), body: String(r.body), at: iso(r.created_at),
        ...(r.read_by_advisor_at ? { readAt: iso(r.read_by_advisor_at) } : {}) }));
    },
    async markThreadRead(_ctx: AdminContext, studentId: string) {
      if (!UUID.test(studentId)) return;
      await exec(`UPDATE thread_message SET read_by_advisor_at = now() WHERE sender_role = 'student' AND read_by_advisor_at IS NULL AND thread_id IN (SELECT id FROM thread WHERE student_id = $1::uuid)`, studentId);
    },
    async reply(ctx: AdminContext, input: { studentId: string; body: string }): Promise<T.ThreadMessage> {
      const studentId = asUuid(input.studentId, "Student");
      await users().get(studentId);
      const advisorId = await assignedAdvisorOf(studentId);
      const [t] = await q<{ id: string }>("SELECT id::text FROM thread WHERE student_id = $1::uuid ORDER BY created_at LIMIT 1", studentId);
      const threadId = t?.id ?? (await q<{ id: string }>("INSERT INTO thread (id, student_id, advisor_id) VALUES (gen_random_uuid(), $1::uuid, $2::uuid) RETURNING id::text", studentId, advisorId))[0]!.id;
      const sender = UUID.test(ctx.actor.userId) ? ctx.actor.userId : null;
      const [m] = await q(`INSERT INTO thread_message (id, thread_id, sender_id, sender_role, body, read_by_advisor_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'advisor', $3, now()) RETURNING id::text, created_at`, threadId, sender, input.body);
      await ctx.write("advisors.message", { type: "student", id: studentId }, { after: { messageId: m!.id } });
      return { id: String(m!.id), studentId, from: "advisor", fromId: ctx.actor.userId, body: input.body, at: iso(m!.created_at) };
    },

    async docs(studentId: string): Promise<T.DocReview[]> {
      const port = ext().documents;
      const advisorId = await assignedAdvisorOf(studentId);
      if (!port?.advisorList || !advisorId) return [];
      return (await port.advisorList(advisorId)).filter((d) => d.grant.studentId === studentId).map((d) => ({ id: d.grant.id, studentId, name: d.title, type: d.docType,
        state: (d.review?.state ?? "uploaded") as T.DocReviewState, ...(d.review?.reason ? { reason: d.review.reason } : {}), version: 1, updatedAt: "", comments: [] }));
    },
    async reviewDoc(ctx: AdminContext, input: { docId: string; studentId?: string; state: T.DocReviewState; reason?: string; comment?: string }) {
      const port = ext().documents;
      if (!port?.advisorSetReview) throw new AppError("conflict", "Document review is not connected to the documents module, so nothing was changed");
      if (input.state === "needs_changes" && !input.reason?.trim()) throw new AppError("validation_failed", "A reason is required when asking for changes", { details: { field: "reason" } });
      const studentId = input.studentId ?? "";
      const advisorId = (studentId && (await assignedAdvisorOf(studentId))) || ctx.actor.userId;
      await port.advisorSetReview(advisorId, input.docId, input.state, input.reason);
      await ctx.write("advisors.document.review", { type: "student", id: studentId || input.docId }, { after: { state: input.state, reason: input.reason } });
    },

    async planNotes(studentId: string): Promise<T.Note[]> {
      if (!UUID.test(studentId)) return [];
      const rows = await q(`SELECT id::text, subject_user_id::text AS user_id, COALESCE(author_id::text, author_ref, '') AS author, body, ${STAFF_NOTE_AT} FROM staff_note
        WHERE subject_user_id = $1::uuid AND kind = 'plan' AND deleted_at IS NULL ORDER BY staff_note.created_at DESC, id DESC LIMIT 500`, studentId);
      return rows.map((r) => ({ id: String(r.id), userId: String(r.user_id), authorId: String(r.author), body: String(r.body), at: iso(r.created_at), internal: true }));
    },
    async addPlanNote(ctx: AdminContext, input: { studentId: string; body: string }): Promise<T.Note> {
      await users().get(asUuid(input.studentId, "Student"));
      const n = await insertStaffNote(db, { subjectUserId: input.studentId, kind: "plan", authorId: ctx.actor.userId, body: input.body });
      await ctx.write("advisors.plan_note.add", { type: "student", id: input.studentId }, { after: { noteId: n.id } }); // the id only: the text lives in staff_note
      return { id: n.id, userId: input.studentId, authorId: ctx.actor.userId, body: input.body, at: n.at, internal: true };
    },
    async setMilestone(ctx: AdminContext, input: { studentId: string; milestone: T.Assignment["milestone"] }) {
      const [before] = await q<{ milestone: string }>("SELECT milestone FROM advisor_assignment WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL LIMIT 1", asUuid(input.studentId, "Student"));
      if (!before) throw new AppError("not_found", "Not assigned");
      await exec("UPDATE advisor_assignment SET milestone = $2 WHERE student_id = $1::uuid AND status = 'active' AND ended_at IS NULL", input.studentId, input.milestone);
      await ctx.write("advisors.milestone", { type: "student", id: input.studentId }, { before: { milestone: before.milestone }, after: { milestone: input.milestone } });
    },

    async studentSummary(studentId: string) { return users().get(asUuid(studentId, "Student")); },

    async portalInfo(studentId: string): Promise<T.PortalAccessInfo | null> {
      if (!UUID.test(studentId)) return null;
      const [p] = await q("SELECT created_at, expires_at, revoked_at FROM portal_access WHERE student_id = $1::uuid ORDER BY created_at DESC LIMIT 1", studentId);
      if (!p) return null;
      const hist = await q("SELECT action, created_at FROM audit_log WHERE target_id = $1 AND action LIKE 'advisors.portal_access%' ORDER BY id DESC LIMIT 20", studentId);
      return { studentId, system: "portal", sharedAt: iso(p.created_at), expiresAt: iso(p.expires_at), revoked: !!p.revoked_at || Date.parse(iso(p.expires_at)) < Date.now(), history: hist.map((h) => ({ at: iso(h.created_at), event: String(h.action) })) };
    },
    async revealPortalAccess(ctx: AdminContext, input: { studentId: string; reason: string }, vault?: { reveal(studentId: string, advisorId: string, opts: { reason: string; twoFactorVerified: boolean }): Promise<string> }) {
      const v = vault ?? ext().portalVault;
      if (!v) throw new AppError("conflict", "The credential vault is not connected, so the shared login cannot be shown");
      const info = await svc.portalInfo(asUuid(input.studentId, "Student"));
      if (!info || info.revoked) throw new AppError("not_found", "No active shared access");
      await ctx.sensitiveRead("advisors.portal_access.reveal", { type: "student", id: input.studentId }, input.reason); // never the value
      return { value: await v.reveal(input.studentId, ctx.actor.userId, { reason: input.reason, twoFactorVerified: !!ctx.session.twoFactorVerified }) };
    },
  };
  return svc;
}

/** Read as UTC text so the time does not depend on the driver's or the session's time zone (same as the audit store). */
export const STAFF_NOTE_AT = `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at`;

/**
 * One staff note about a user, in `staff_note`. The author is linked when it is a user row; any other actor ("owner-env", a job)
 * is kept as text. Shared by the advisor workspace (kind `plan`) and the Users console (kind `user`).
 */
export async function insertStaffNote(db: Pick<SqlTx, "$queryRawUnsafe">, n: { subjectUserId: string; kind: "plan" | "user"; authorId: string; body: string }): Promise<{ id: string; at: string }> {
  const [row] = await db.$queryRawUnsafe<{ id: string; created_at: unknown }[]>(
    `WITH a AS (SELECT (SELECT id FROM app_user WHERE id = $3::uuid) AS id)
     INSERT INTO staff_note (id, subject_user_id, author_id, author_ref, kind, body)
     SELECT gen_random_uuid(), $1::uuid, a.id, CASE WHEN a.id IS NULL THEN $4::text END, $2, $5 FROM a RETURNING id::text, ${STAFF_NOTE_AT}`,
    n.subjectUserId, n.kind, UUID.test(n.authorId) ? n.authorId : null, n.authorId, n.body);
  return { id: row!.id, at: iso(row!.created_at) };
}
