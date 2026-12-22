import type { JobPorts } from "./ports";

interface Sql {
  $executeRawUnsafe(sql: string, ...v: unknown[]): Promise<number>;
}

/**
 * The SQL behind the retention job. Chat transcripts are deleted by whole conversation (messages cascade); a signed-in user's
 * conversation is judged by its last activity. Anonymous (guest) sessions that were never claimed by an account go with their chats;
 * a claimed session is left alone because its data now belongs to the account and follows account deletion instead.
 * Rows of `ai_usage` keep only a conversation id and token counts, no text, so they are not touched here.
 */
export function createRetentionPort(db: Sql): NonNullable<JobPorts["retention"]> {
  return {
    async purgeAnonymousSessions(olderThan) {
      const at = olderThan.toISOString();
      const conversations = await db.$executeRawUnsafe(
        `DELETE FROM conversation WHERE user_id IS NULL AND guest_session_id IN (SELECT id FROM guest_session WHERE claimed_by_user_id IS NULL AND created_at < $1::timestamptz)`, at);
      const sessions = await db.$executeRawUnsafe(`DELETE FROM guest_session WHERE claimed_by_user_id IS NULL AND created_at < $1::timestamptz`, at);
      return { sessions, conversations };
    },
    async purgeConversations(olderThan) {
      return db.$executeRawUnsafe(`DELETE FROM conversation WHERE COALESCE(last_message_at, created_at) < $1::timestamptz`, olderThan.toISOString());
    },
    async purgeAuditLogs(olderThan) {
      // The table's trigger independently refuses any row younger than 24 months.
      return db.$executeRawUnsafe(`DELETE FROM audit_log WHERE created_at < $1::timestamptz`, olderThan.toISOString());
    },
  };
}
