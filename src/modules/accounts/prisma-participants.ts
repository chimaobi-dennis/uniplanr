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
