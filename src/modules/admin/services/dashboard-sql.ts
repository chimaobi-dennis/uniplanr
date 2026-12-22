/**
 * Dashboard tiles on the real database. Every number is a count or sum over a real table, for a window that is stated on the page.
 * Things that have no source yet (link clicks, support tickets, SLA clocks) are not shown, rather than invented.
 */
import type { SqlTx } from "../sql-audit";
import type * as T from "../types";

/** A published edition that is still open or expected is "stale" when nobody verified it in this many days. */
export const STALE_EDITION_DAYS = 90;
const num = (v: unknown) => Number(v ?? 0);

export function createSqlDashboardOverrides(db: SqlTx, now: () => Date = () => new Date()) {
  const q = async <X = Record<string, unknown>>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);
  const one = async (sql: string, ...v: unknown[]) => (await q(sql, ...v))[0] ?? {};
  return {
    async metrics(): Promise<T.DashboardMetrics> {
      const at = now();
      const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString();
      const d30 = new Date(at.getTime() - 30 * 86_400_000).toISOString();
      const d14 = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - 13)).toISOString();
      const d7 = new Date(at.getTime() - 7 * 86_400_000).toISOString();
      const stale = new Date(at.getTime() - STALE_EDITION_DAYS * 86_400_000).toISOString();

      const [people, paying, mrr, ai, aiPlan, ingest, editions, deliveries, backlog, signups, planSales] = await Promise.all([
        one(`SELECT
          (SELECT count(*) FROM app_user u WHERE u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.key <> 'student')) AS students,
          (SELECT count(DISTINCT c.user_id) FROM conversation c WHERE c.user_id IS NOT NULL AND c.deleted_at IS NULL) AS chatted,
          (SELECT count(*) FROM student_profile sp WHERE sp.is_active AND sp.completeness >= 60) AS profiled`),
        one(`SELECT count(DISTINCT s.user_id) AS paying FROM subscription s JOIN plan p ON p.id = s.plan_id
             WHERE p.key <> 'free' AND s.status IN ('active','trialing') AND (s.current_period_end IS NULL OR s.current_period_end > now())`),
        // MRR: active paid monthly subscriptions at the plan's current default monthly price. Season passes are one-off and excluded; grants are free.
        one(`SELECT COALESCE(sum(pp.amount_minor), 0) AS minor, COALESCE(max(pp.currency), 'USD') AS currency
             FROM subscription s JOIN plan_price pp ON pp.plan_id = s.plan_id AND pp.interval = 'monthly' AND pp.region IS NULL AND pp.active
             WHERE s.source = 'paid' AND s.period_kind = 'monthly' AND s.status IN ('active','trialing') AND (s.current_period_end IS NULL OR s.current_period_end > now())`),
        one(`SELECT COALESCE(sum(cost_micros), 0) AS total, count(DISTINCT user_id) AS users FROM ai_usage WHERE created_at >= $1::timestamptz`, monthStart),
        q(`SELECT COALESCE(plan_key, 'none') AS plan, COALESCE(sum(cost_micros), 0) AS cost FROM ai_usage WHERE created_at >= $1::timestamptz GROUP BY 1 ORDER BY 2 DESC`, monthStart),
        one(`SELECT (SELECT count(*) FROM ingestion_review_item WHERE status = 'pending') AS queue,
                    (SELECT count(*) FROM ingestion_job WHERE status = 'failed' AND created_at >= $1::timestamptz) AS failures`, d7),
        one(`SELECT count(*) AS stale FROM program_edition WHERE review_status = 'published' AND status IN ('open','expected') AND (verified_at IS NULL OR verified_at < $1::timestamptz)`, stale),
        one(`SELECT
          count(*) FILTER (WHERE status IN ('sent','delivered','opened','clicked')) AS sent,
          count(*) FILTER (WHERE status IN ('failed','bounced')) AS failed,
          count(*) FILTER (WHERE channel::text = 'sms' AND status IN ('sent','delivered','opened','clicked')) AS sms_sent,
          count(*) FILTER (WHERE channel::text = 'sms' AND status IN ('failed','bounced')) AS sms_failed
          FROM notification_delivery WHERE queued_at >= $1::timestamptz`, d30),
        one(`SELECT (SELECT count(*) FROM advisor_assignment WHERE status = 'active' AND ended_at IS NULL) AS active_assignments,
                    (SELECT count(*) FROM notification_delivery WHERE status = 'queued' AND queued_at < now() - interval '1 hour') AS stuck`),
        q(`SELECT to_char(date_trunc('day', created_at), 'MM-DD') AS day, count(*) AS n FROM app_user WHERE deleted_at IS NULL AND created_at >= $1::timestamptz GROUP BY 1`, d14),
        q(`SELECT to_char(date_trunc('day', created_at), 'MM-DD') AS day, count(*) AS n FROM subscription s WHERE s.source = 'paid' AND created_at >= $1::timestamptz GROUP BY 1`, d14),
      ]);

      const students = num(people.students), chatted = num(people.chatted), profiled = num(people.profiled), payingUsers = num(paying.paying);
      const aiTotal = num(ai.total), aiUsers = num(ai.users);
      const perPlan: Record<string, number> = {};
      for (const r of aiPlan) perPlan[String(r.plan)] = num(r.cost);
      const byDay = (rows: Record<string, unknown>[]) => new Map(rows.map((r) => [String(r.day), num(r.n)]));
      const su = byDay(signups), ps = byDay(planSales);
      const series = Array.from({ length: 14 }, (_, i) => {
        const day = new Date(Date.parse(d14) + i * 86_400_000).toISOString().slice(5, 10);
        return { day, signups: su.get(day) ?? 0, plans: ps.get(day) ?? 0 };
      });
      return {
        source: "real",
        asOf: at.toISOString(),
        funnel: [
          { stage: "Students registered", count: students },
          { stage: "Started a chat", count: chatted },
          { stage: "Profile 60%+ complete", count: profiled },
          { stage: "On a paid plan", count: payingUsers },
        ],
        mrrMinor: num(mrr.minor), currency: String(mrr.currency ?? "USD"),
        conversionPct: Math.round((payingUsers / Math.max(1, students)) * 1000) / 10,
        aiCost: { perPlan, perActiveUserMicroUsd: Math.round(aiTotal / Math.max(1, aiUsers)), totalMicroUsd: aiTotal },
        ingestion: { queueSize: num(ingest.queue), staleEditions: num(editions.stale), failures: num(ingest.failures) },
        reminders: { sent: num(deliveries.sent), failed: num(deliveries.failed), sms: { sent: num(deliveries.sms_sent), failed: num(deliveries.sms_failed) } },
        backlog: { activeAdvisorAssignments: num(backlog.active_assignments), stuckDeliveries: num(backlog.stuck) },
        series,
      };
    },
  };
}
