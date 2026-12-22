import type { UserActivityContext } from "./types";

/** Raw SQL surface of the Prisma client (the same one `configureNotifications` receives). */
export interface SignalDb { $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T> }

/** A profile counts as complete from this score on (0..100, the same score the chat side panel shows). Below it, the nudge emails continue. */
export const PROFILE_COMPLETE_SCORE = 80;
/** Only recent behaviour is nudged about: an old click is not an abandoned application, an old unpaid order is not an outstanding invoice. */
export const SIGNAL_WINDOW_DAYS = 14;

export interface LifecycleSignals {
  profileComplete: boolean;
  lastProgrammeViewedAt?: Date;
  abandonedAt?: Date;
  paymentPendingSince?: Date;
}

type Row = Record<string, unknown>;
/** Instants cross the driver as epoch seconds: no time-zone interpretation anywhere between the database and the rule engine. */
const at = (v: unknown) => (v == null ? undefined : new Date(Number(v) * 1000));

/**
 * Lifecycle signals from the tables that own them, for many users at once (four queries, not four per user):
 *  - profileComplete: the active profile's completeness score is at least PROFILE_COMPLETE_SCORE; no profile means not complete.
 *  - lastProgrammeViewedAt: the latest programme interaction we record (a portal click or a saved programme). Page views are not recorded.
 *  - abandonedAt: the latest "open the portal to add this programme" click, in the window, for a programme the student has not confirmed adding.
 *  - paymentPendingSince: the oldest still-pending order in the window with no paid order from that student since.
 */
export async function loadLifecycleSignals(db: SignalDb, userIds: string[], now: Date): Promise<Map<string, LifecycleSignals>> {
  const out = new Map<string, LifecycleSignals>(userIds.map((id) => [id, { profileComplete: false }]));
  if (!userIds.length) return out;
  const since = new Date(now.getTime() - SIGNAL_WINDOW_DAYS * 86_400_000).toISOString();
  const [profiles, views, abandoned, pending] = await Promise.all([
    db.$queryRawUnsafe<Row[]>("SELECT DISTINCT ON (user_id) user_id::text AS user_id, completeness FROM student_profile WHERE user_id = ANY($1::uuid[]) AND is_active ORDER BY user_id, version DESC", userIds),
    db.$queryRawUnsafe<Row[]>(`SELECT user_id::text AS user_id, extract(epoch FROM max(at))::float8 AS at FROM (
        SELECT user_id, created_at AS at FROM portal_click WHERE user_id = ANY($1::uuid[])
        UNION ALL SELECT user_id, created_at FROM saved_program WHERE user_id = ANY($1::uuid[])) t GROUP BY user_id`, userIds),
    db.$queryRawUnsafe<Row[]>(`SELECT c.user_id::text AS user_id, extract(epoch FROM max(c.created_at))::float8 AS at FROM portal_click c
        WHERE c.user_id = ANY($1::uuid[]) AND c.outcome = 'redirected' AND c.created_at > $2::timestamptz
          AND NOT EXISTS (SELECT 1 FROM guide_programme gp JOIN guide g ON g.id = gp.guide_id
                          WHERE g.user_id = c.user_id AND gp.edition_id = c.edition_id AND gp.added_to_portal_at IS NOT NULL)
        GROUP BY c.user_id`, userIds, since),
    db.$queryRawUnsafe<Row[]>(`SELECT o.user_id::text AS user_id, extract(epoch FROM min(o.created_at))::float8 AS at FROM payment_order o
        WHERE o.user_id = ANY($1::uuid[]) AND o.status = 'pending' AND o.created_at > $2::timestamptz
          AND NOT EXISTS (SELECT 1 FROM payment_order p WHERE p.user_id = o.user_id AND p.status = 'paid' AND p.created_at >= o.created_at)
        GROUP BY o.user_id`, userIds, since),
  ]);
  for (const r of profiles) out.get(String(r.user_id))!.profileComplete = Number(r.completeness) >= PROFILE_COMPLETE_SCORE;
  for (const r of views) out.get(String(r.user_id))!.lastProgrammeViewedAt = at(r.at);
  for (const r of abandoned) out.get(String(r.user_id))!.abandonedAt = at(r.at);
  for (const r of pending) out.get(String(r.user_id))!.paymentPendingSince = at(r.at);
  return out;
}

export function activityContext(u: { id: string; createdAt: Date; emailVerifiedAt?: Date | null; lastActiveAt?: Date | null }, s: LifecycleSignals): UserActivityContext {
  return {
    userId: u.id, signedUpAt: u.createdAt, emailVerified: !!u.emailVerifiedAt, lastActiveAt: u.lastActiveAt ?? undefined,
    profileComplete: s.profileComplete, lastProgrammeViewedAt: s.lastProgrammeViewedAt, abandonedAt: s.abandonedAt, paymentPendingSince: s.paymentPendingSince,
  };
}
