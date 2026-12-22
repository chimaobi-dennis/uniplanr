import type { GuideProgram } from "@/contracts";
import { memoryPort, type ActivityEntry, type PortalShare, type ShareHistoryItem, type StudentPort, type ThreadMessage } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
type Row = Record<string, unknown>;

/**
 * Structural slice of the generated Prisma client (schema `uniplanr`) that the student workspace touches.
 * Typed structurally so this file never imports the generated client; the real client satisfies it.
 */
export interface StudentDb {
  /** Raw SQL for the student tables that have no delegate in the structural slice below (activity, channel choices, share history). */
  $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number>;
  portalClick: { create(a: { data: { editionId: string; userId: string; guideId?: string | null; outcome: "redirected" | "fallback_search" | "blocked" } }): Promise<unknown>; findMany(a: { where: { userId: string }; select: { editionId: true } }): Promise<{ editionId: string }[]> };
  savedProgram: { findMany(a: { where: { userId: string }; select: { editionId: true } }): Promise<{ editionId: string }[]>; findFirst(a: { where: { userId: string; editionId: string } }): Promise<{ id: string } | null>; create(a: { data: { userId: string; editionId: string } }): Promise<unknown>; deleteMany(a: { where: { userId: string; editionId: string } }): Promise<unknown> };
  guideProgramme: {
    findMany(a: { where: { guide: { userId: string }; addedToPortalAt?: { not: null } }; select: { editionId: true } }): Promise<{ editionId: string }[]>;
    updateMany(a: { where: { guide: { userId: string }; editionId: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
  guideEvent: {
    create(a: { data: { guideId: string; guideStepId?: string | null; kind: string; startsAt: Date; timeZone: string; place?: string | null; notes?: string | null } }): Promise<unknown>;
    findMany(a: { where: { guide: { userId: string } }; orderBy: { startsAt: "asc" } }): Promise<{ kind: string; startsAt: Date; place: string | null; notes: string | null; guideStepId: string | null }[]>;
  };
  thread: { findFirst(a: { where: { studentId: string } }): Promise<{ id: string } | null>; create(a: { data: { studentId: string; subject?: string } }): Promise<{ id: string }> };
  threadMessage: {
    create(a: { data: { threadId: string; senderId: string; senderRole: "student"; body: string; readByStudentAt: Date } }): Promise<unknown>;
    findMany(a: { where: { thread: { studentId: string } }; orderBy: { createdAt: "asc" } }): Promise<{ id: string; senderRole: string; body: string; createdAt: Date; readByStudentAt: Date | null }[]>;
    count(a: { where: { thread: { studentId: string }; senderRole: "advisor"; readByStudentAt: null } }): Promise<number>;
    updateMany(a: { where: { thread: { studentId: string }; senderRole: "advisor"; readByStudentAt: null }; data: { readByStudentAt: Date } }): Promise<unknown>;
  };
}

const thread = (r: { id: string; senderRole: string; body: string; createdAt: Date; readByStudentAt: Date | null }): ThreadMessage => ({
  id: r.id, at: r.createdAt.toISOString(), from: r.senderRole === "student" ? "student" : "advisor", body: r.body, readByStudent: r.senderRole === "student" || !!r.readByStudentAt,
});

/** Prisma-backed port. Activity, the reminder channel matrix and portal-share history live in `student_activity`, `reminder_channel_pref` and `portal_share_event`. */
export function createPrismaStudentPort(db: StudentDb, now: () => Date = () => new Date()): StudentPort {
  return {
    ...memoryPort,
    async logPortalClick(userId, e, guideId) {
      await db.portalClick.create({ data: { editionId: e.editionId, userId, guideId: guideId ?? null, outcome: e.mode === "basket" ? "redirected" : "fallback_search" } });
    },
    async clickedEditions(userId) { return new Set((await db.portalClick.findMany({ where: { userId }, select: { editionId: true } })).map((r) => r.editionId)); },
    async confirmedEditions(userId) { return new Set((await db.guideProgramme.findMany({ where: { guide: { userId }, addedToPortalAt: { not: null } }, select: { editionId: true } })).map((r) => r.editionId)); },
    async setConfirmed(userId, editionId, added) {
      await db.guideProgramme.updateMany({ where: { guide: { userId }, editionId }, data: { addedToPortalAt: added ? now() : null } });
    },
    async saveEvent(userId, guideId, e) {
      void userId;
      if (!e.startsAt) return;
      await db.guideEvent.create({ data: { guideId, guideStepId: e.stepId ?? null, kind: e.eventKey, startsAt: new Date(e.startsAt), timeZone: e.timeZone ?? "UTC", place: e.place ?? null, notes: e.title ?? null } });
    },
    async listEvents(userId) {
      return (await db.guideEvent.findMany({ where: { guide: { userId } }, orderBy: { startsAt: "asc" } })).map((r) => ({ eventKey: r.kind, startsAt: r.startsAt.toISOString(), place: r.place ?? undefined, title: r.notes ?? undefined, stepId: r.guideStepId ?? undefined }));
    },
    async toggleSaved(userId, editionId) {
      if (await db.savedProgram.findFirst({ where: { userId, editionId } })) { await db.savedProgram.deleteMany({ where: { userId, editionId } }); return false; }
      await db.savedProgram.create({ data: { userId, editionId } });
      return true;
    },
    async savedEditions(userId) { return (await db.savedProgram.findMany({ where: { userId }, select: { editionId: true } })).map((r) => r.editionId); },
    async postStudentMessage(userId, body) {
      const t = (await db.thread.findFirst({ where: { studentId: userId } })) ?? (await db.thread.create({ data: { studentId: userId, subject: "Advisor" } }));
      await db.threadMessage.create({ data: { threadId: t.id, senderId: userId, senderRole: "student", body, readByStudentAt: now() } });
    },
    async listThread(userId) { return (await db.threadMessage.findMany({ where: { thread: { studentId: userId } }, orderBy: { createdAt: "asc" } })).map(thread); },
    async unreadAdvisorCount(userId) { return db.threadMessage.count({ where: { thread: { studentId: userId }, senderRole: "advisor", readByStudentAt: null } }); },
    async markThreadRead(userId) { await db.threadMessage.updateMany({ where: { thread: { studentId: userId }, senderRole: "advisor", readByStudentAt: null }, data: { readByStudentAt: now() } }); },
    async setPrograms(userId, _guideId, programs: GuideProgram[]) {
      for (const p of programs) {
        await db.guideProgramme.updateMany({
          where: { guide: { userId }, editionId: p.programEditionId },
          data: { rank: p.rank, outcome: p.outcome, accepted: p.accepted, ...(p.accepted ? { acceptedAt: now() } : { acceptedAt: null }), outcomeAt: p.outcome === "pending" ? null : now() },
        });
      }
    },
    async logActivity(userId, e) {
      if (!UUID.test(userId)) return;
      await db.$executeRawUnsafe("INSERT INTO student_activity (id, user_id, at, actor, actor_name, action, detail) VALUES (gen_random_uuid(), $1::uuid, COALESCE($2::timestamptz, now()), $3, $4, $5, $6)",
        userId, e.at ?? null, e.actor, e.actorName ?? null, e.action, e.detail ?? null);
    },
    async listActivity(userId): Promise<ActivityEntry[]> {
      if (!UUID.test(userId)) return [];
      const rows = await db.$queryRawUnsafe<Row[]>("SELECT id::text AS id, at, actor, actor_name, action, detail FROM student_activity WHERE user_id = $1::uuid ORDER BY at DESC, id DESC LIMIT 200", userId);
      return rows.map((r) => ({ id: String(r.id), at: iso(r.at), actor: r.actor as ActivityEntry["actor"], actorName: (r.actor_name as string | null) ?? undefined, action: String(r.action), detail: (r.detail as string | null) ?? undefined }));
    },
    async getMatrix(userId) {
      if (!UUID.test(userId)) return undefined;
      const rows = await db.$queryRawUnsafe<Row[]>("SELECT reminder_type, email, in_app, sms FROM reminder_channel_pref WHERE user_id = $1::uuid", userId);
      if (!rows.length) return undefined;
      return Object.fromEntries(rows.map((r) => [String(r.reminder_type), { email: !!r.email, in_app: !!r.in_app, sms: !!r.sms }]));
    },
    async setMatrix(userId, m) {
      if (!UUID.test(userId)) return;
      for (const [type, c] of Object.entries(m)) {
        await db.$executeRawUnsafe(`INSERT INTO reminder_channel_pref (user_id, reminder_type, email, in_app, sms, updated_at) VALUES ($1::uuid, $2, $3, $4, $5, now())
          ON CONFLICT (user_id, reminder_type) DO UPDATE SET email = EXCLUDED.email, in_app = EXCLUDED.in_app, sms = EXCLUDED.sms, updated_at = now()`, userId, type, !!c.email, !!c.in_app, !!c.sms);
      }
    },
    async recordShare(userId, s: PortalShare) {
      if (!UUID.test(userId)) return;
      await db.$executeRawUnsafe("INSERT INTO portal_share_event (id, user_id, guide_id, at, action, by_role, expires_at, consent_version) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::timestamptz, 'shared', 'student', $4::timestamptz, $5)",
        userId, UUID.test(s.applicationId) ? s.applicationId : null, s.sharedAt, s.expiresAt, s.consentVersion);
      await this.logActivity(userId, { actor: "student", action: "Shared portal access with your advisor", detail: `until ${s.expiresAt.slice(0, 10)}` });
    },
    async recordRevoke(userId) {
      if (!UUID.test(userId)) return;
      const last = (await db.$queryRawUnsafe<Row[]>("SELECT action FROM portal_share_event WHERE user_id = $1::uuid AND action IN ('shared', 'revoked', 'expired') ORDER BY at DESC, id DESC LIMIT 1", userId))[0];
      if (last?.action !== "shared") return;
      await db.$executeRawUnsafe("INSERT INTO portal_share_event (id, user_id, at, action, by_role) VALUES (gen_random_uuid(), $1::uuid, now(), 'revoked', 'student')", userId);
      await this.logActivity(userId, { actor: "student", action: "Revoked portal access (stored value deleted)" });
    },
    /** Active only while the encrypted row still exists: expiry, an advisor change or a deletion elsewhere ends it without a student action. */
    async currentShare(userId, at = new Date()): Promise<PortalShare | undefined> {
      if (!UUID.test(userId)) return undefined;
      const last = (await db.$queryRawUnsafe<Row[]>("SELECT guide_id::text AS guide_id, at, action, expires_at, consent_version FROM portal_share_event WHERE user_id = $1::uuid AND action IN ('shared', 'revoked', 'expired') ORDER BY at DESC, id DESC LIMIT 1", userId))[0];
      if (!last || last.action !== "shared" || !last.expires_at || new Date(iso(last.expires_at)) <= new Date(at)) return undefined;
      const live = await db.$queryRawUnsafe<Row[]>("SELECT 1 AS one FROM portal_access WHERE student_id = $1::uuid AND revoked_at IS NULL AND expires_at > $2::timestamptz LIMIT 1", userId, new Date(at).toISOString());
      if (!live.length) return undefined;
      return { applicationId: (last.guide_id as string | null) ?? "", sharedAt: iso(last.at), expiresAt: iso(last.expires_at), consentVersion: String(last.consent_version ?? "") };
    },
    async shareHistory(userId): Promise<ShareHistoryItem[]> {
      if (!UUID.test(userId)) return [];
      const rows = await db.$queryRawUnsafe<Row[]>("SELECT at, action, by_role, expires_at FROM portal_share_event WHERE user_id = $1::uuid ORDER BY at DESC, id DESC LIMIT 100", userId);
      const out: ShareHistoryItem[] = rows.map((r) => ({ at: iso(r.at), action: r.action as ShareHistoryItem["action"], by: r.by_role as ShareHistoryItem["by"] }));
      const last = rows.find((r) => ["shared", "revoked", "expired"].includes(String(r.action)));
      // A share that ran out without anyone acting on it: say so, at the moment it ended.
      if (last?.action === "shared" && last.expires_at && new Date(iso(last.expires_at)) <= new Date()) out.unshift({ at: iso(last.expires_at), action: "expired", by: "system" });
      return out.sort((a, b) => b.at.localeCompare(a.at));
    },
    /** guides (real) reads guide_programme itself: nothing to overlay. */
    async programsOverride() { return null; },
  };
}
