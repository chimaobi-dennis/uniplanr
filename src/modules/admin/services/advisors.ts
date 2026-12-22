import { AppError } from "@/contracts";
import type { AdminContext } from "../guard";
import type { AdminState } from "../store";
import type * as T from "../types";

export function createAdvisorService(s: AdminState) {
  const advisors = () => [...s.staff.values()].filter((u) => u.roles.includes("advisor"));
  const student = (id: string) => { const u = s.users.get(id); if (!u) throw new AppError("not_found", "Student not found"); return u; };
  return {
    source: "demo" as "demo" | "real",
    docsAvailable: () => true,
    studentSummary: async (id: string) => student(id),
    planNotes: async (id: string) => s.notes.filter((n) => n.userId === id),
    advisors,
    workload: () => advisors().map((a) => ({ advisor: a, assigned: s.assignments.filter((x) => x.advisorId === a.id).length, overdue: s.assignments.filter((x) => x.advisorId === a.id && x.slaDueAt !== null && x.slaDueAt < "2026-12-22T09:00:00Z").length })),
    /** Advisors only ever receive their own assignments; the caller passes the session's user id. */
    assignedTo: (advisorId: string) => s.assignments.filter((a) => a.advisorId === advisorId).map((a) => ({ ...a, student: student(a.studentId) })),
    all: () => s.assignments.map((a) => ({ ...a, student: student(a.studentId) })),
    unassignedPremium: () => [...s.users.values()].filter((u) => u.plan === "premium" && !s.assignments.some((a) => a.studentId === u.id)),
    async assign(ctx: AdminContext, input: { studentId: string; advisorId: string | "auto"; reason?: string }) {
      const st = student(input.studentId);
      let advisorId = input.advisorId;
      if (advisorId === "auto") { // round-robin: least loaded
        advisorId = [...advisors()].map((a) => ({ id: a.id, n: s.assignments.filter((x) => x.advisorId === a.id).length })).sort((a, b) => a.n - b.n)[0]!.id;
      }
      if (!s.staff.get(advisorId)?.roles.includes("advisor")) throw new AppError("validation_failed", "Not an advisor");
      const prev = s.assignments.find((a) => a.studentId === st.id);
      s.assignments = s.assignments.filter((a) => a.studentId !== st.id);
      s.assignments.push({ advisorId, studentId: st.id, since: ctx.at, slaDueAt: new Date(Date.parse(ctx.at) + 2 * 86_400_000).toISOString(), milestone: prev?.milestone ?? "intake" });
      st.advisorId = advisorId;
      // reassigning the advisor deletes shared portal access (ADMIN_PLAN §3.3a)
      if (prev && prev.advisorId !== advisorId) { const p = s.portal.get(st.id); if (p) { p.revoked = true; p.history.push({ at: ctx.at, event: "deleted: advisor reassigned" }); } }
      await ctx.write("advisors.assign", { type: "student", id: st.id }, { before: { advisorId: prev?.advisorId }, after: { advisorId } }, input.reason);
    },
    async bulkAssign(ctx: AdminContext, input: { studentIds: string[]; advisorId: string | "auto"; dryRun: boolean }) {
      if (input.dryRun) return { dryRun: true, count: input.studentIds.length };
      for (const id of input.studentIds) await this.assign(ctx, { studentId: id, advisorId: input.advisorId });
      return { dryRun: false, count: input.studentIds.length };
    },
    // thread with read state
    thread: (studentId: string) => s.thread.filter((m) => m.studentId === studentId),
    async markThreadRead(ctx: AdminContext, studentId: string) {
      for (const m of s.thread) if (m.studentId === studentId && m.from === "student" && !m.readAt) m.readAt = ctx.at;
    },
    async reply(ctx: AdminContext, input: { studentId: string; body: string }) {
      const m: T.ThreadMessage = { id: `m${s.thread.length + 1}`, studentId: input.studentId, from: "advisor", fromId: ctx.actor.userId, body: input.body, at: ctx.at };
      s.thread.push(m);
      await ctx.write("advisors.message", { type: "student", id: input.studentId }, { after: { messageId: m.id } });
      return m;
    },
    docs: (studentId: string) => s.docReviews.filter((d) => d.studentId === studentId),
    async reviewDoc(ctx: AdminContext, input: { docId: string; studentId?: string; state: T.DocReviewState; reason?: string; comment?: string }) {
      const d = s.docReviews.find((x) => x.id === input.docId); if (!d) throw new AppError("not_found", "Document not found");
      if (input.state === "needs_changes" && !input.reason?.trim()) throw new AppError("validation_failed", "A reason is required when asking for changes", { details: { field: "reason" } });
      const before = { state: d.state, reason: d.reason };
      d.state = input.state; d.reason = input.reason; d.updatedAt = ctx.at; d.version += input.state === "verified" ? 0 : 0;
      if (input.comment) d.comments.push({ by: ctx.actor.userId, body: input.comment, at: ctx.at });
      await ctx.write("advisors.document.review", { type: "student", id: d.studentId }, { before, after: { state: d.state, reason: d.reason } });
      return d;
    },
    async addPlanNote(ctx: AdminContext, input: { studentId: string; body: string }) {
      const n: T.Note = { id: `note_${s.notes.length + 1}`, userId: input.studentId, authorId: ctx.actor.userId, body: input.body, at: ctx.at, internal: true };
      s.notes.push(n);
      await ctx.write("advisors.plan_note.add", { type: "student", id: input.studentId }, { after: { noteId: n.id } });
      return n;
    },
    setMilestone: async (ctx: AdminContext, input: { studentId: string; milestone: T.Assignment["milestone"] }) => {
      const a = s.assignments.find((x) => x.studentId === input.studentId); if (!a) throw new AppError("not_found", "Not assigned");
      const before = a.milestone; a.milestone = input.milestone;
      await ctx.write("advisors.milestone", { type: "student", id: input.studentId }, { before: { milestone: before }, after: { milestone: a.milestone } });
    },
    // ── portal access (vault lives in WS-L crypto; the admin side never holds or logs the value) ──
    portalInfo: (studentId: string) => s.portal.get(studentId) ?? null,
    /** Reveal: advisor 2FA + audit + student notified. Returns a one-time handle; the value is fetched from the vault adapter. */
    async revealPortalAccess(ctx: AdminContext, input: { studentId: string; reason: string }, vault: { reveal(studentId: string): Promise<string> } = { reveal: async () => "[vault adapter pending WS-L]" }) {
      const p = s.portal.get(input.studentId);
      if (!p || p.revoked || p.expiresAt < ctx.at) throw new AppError("not_found", "No active shared access");
      p.history.push({ at: ctx.at, event: `revealed by ${ctx.actor.userId}` });
      await ctx.sensitiveRead("advisors.portal_access.reveal", { type: "student", id: input.studentId }, input.reason); // never the value
      s.thread.push({ id: `m${s.thread.length + 1}`, studentId: input.studentId, from: "advisor", fromId: "system", body: "Your coach viewed the shared portal login.", at: ctx.at });
      return { value: await vault.reveal(input.studentId) };
    },
  };
}
