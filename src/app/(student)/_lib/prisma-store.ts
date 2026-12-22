import type { GuideProgram } from "@/contracts";
import { memoryPort, type StudentPort, type ThreadMessage } from "./store";

/**
 * Structural slice of the generated Prisma client (schema `uniplanr`) that the student workspace touches.
 * Typed structurally so this file never imports the generated client; the real client satisfies it.
 */
export interface StudentDb {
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

/** Prisma-backed port. Activity, portal-share metadata and the channel matrix have no owning table yet and stay on the memory port. */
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
    /** guides (real) reads guide_programme itself: nothing to overlay. */
    async programsOverride() { return null; },
  };
}
