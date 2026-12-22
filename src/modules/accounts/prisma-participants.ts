import type { PrismaClient } from "@/generated/prisma/client";
import type { DataParticipant } from "./types";

/**
 * Saved programmes live in `saved_program` (shared table, keyed by user or guest session), so accounts moves them itself on claim.
 * Conversations are claimed by the chat module's own participant.
 */
export function createSavedProgrammesParticipant(db: PrismaClient): DataParticipant {
  return {
    name: "saved_programmes",
    async claim(anonymousId, userId) {
      await db.$transaction(async (tx) => {
        const guestRows = await tx.savedProgram.findMany({ where: { guestSessionId: anonymousId } });
        if (!guestRows.length) return;
        const have = new Set((await tx.savedProgram.findMany({ where: { userId }, select: { editionId: true } })).map((r) => r.editionId));
        for (const r of guestRows) {
          if (have.has(r.editionId)) await tx.savedProgram.delete({ where: { id: r.id } }); // already saved by the user: keep theirs
          else await tx.savedProgram.update({ where: { id: r.id }, data: { userId, guestSessionId: null } });
        }
      });
    },
    async export(userId) {
      const rows = await db.savedProgram.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
      return rows.map((r) => ({ editionId: r.editionId, note: r.note, savedAt: r.createdAt.toISOString() }));
    },
    // Rows go with the user (ON DELETE CASCADE).
  };
}

/**
 * The student workspace's own records: the activity timeline, reminder channel choices and the history of portal-login sharing.
 * None hold a secret (the shared login stays encrypted in `portal_access` and is never exported). Rows go with the user (ON DELETE CASCADE).
 */
export function createStudentStateParticipant(db: PrismaClient): DataParticipant {
  return {
    name: "student_workspace",
    async export(userId) {
      const [activity, reminderChannels, portalSharing] = await Promise.all([
        db.studentActivity.findMany({ where: { userId }, orderBy: { at: "asc" } }),
        db.reminderChannelPref.findMany({ where: { userId }, orderBy: { reminderType: "asc" } }),
        db.portalShareEvent.findMany({ where: { userId }, orderBy: { at: "asc" } }),
      ]);
      return {
        activity: activity.map((r) => ({ at: r.at.toISOString(), actor: r.actor, action: r.action, detail: r.detail })),
        reminderChannels: reminderChannels.map((r) => ({ reminderType: r.reminderType, email: r.email, inApp: r.inApp, sms: r.sms })),
        portalSharing: portalSharing.map((r) => ({ at: r.at.toISOString(), action: r.action, by: r.byRole, expiresAt: r.expiresAt?.toISOString() ?? null })),
      };
    },
  };
}
