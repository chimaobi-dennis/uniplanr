import type { AdminState } from "../store";
import { NOW } from "../store";
import type * as T from "../types";

/** Metric hooks: each reads a fake data source today; the real source replaces the function body at integration. */
export function createDashboardService(s: AdminState) {
  return {
    metrics(): T.DashboardMetrics | Promise<T.DashboardMetrics> {
      const users = [...s.users.values()];
      const paid = users.filter((u) => u.plan !== "free");
      const price = (k: string) => s.plans.find((p) => p.key === k)?.monthlyMinor ?? 0;
      const mrr = paid.reduce((a, u) => a + price(u.plan), 0);
      const aiTotal = s.aiSpend.reduce((a, r) => a + r.costMicroUsd, 0);
      const perPlan: Record<string, number> = {}; for (const r of s.aiSpend) perPlan[r.plan] = (perPlan[r.plan] ?? 0) + r.costMicroUsd;
      const active = users.filter((u) => u.lastActiveAt > new Date(Date.parse(NOW) - 30 * 86_400_000).toISOString()).length;
      const chats = Math.round(users.length * 0.8), profiled = users.filter((u) => u.profileCompleteness >= 60).length;
      return {
        source: "demo",
        asOf: NOW,
        funnel: [{ stage: "Link clicks", count: Math.round(users.length * 3.1) }, { stage: "Chats started", count: chats }, { stage: "Profile complete", count: profiled }, { stage: "Matched", count: Math.round(profiled * 0.9) }, { stage: "Plans created", count: Math.round(profiled * 0.7) }, { stage: "Paid", count: paid.length }],
        mrrMinor: mrr, currency: "USD", conversionPct: Math.round((paid.length / Math.max(1, users.length)) * 1000) / 10,
        aiCost: { perPlan, perActiveUserMicroUsd: Math.round(aiTotal / Math.max(1, active)), totalMicroUsd: aiTotal },
        ingestion: { queueSize: 14, staleEditions: 9, failures: 2 },
        reminders: { sent: s.rules.reduce((a, r) => a + (r.lastRunSent ?? 0), 0), failed: s.rules.reduce((a, r) => a + (r.lastRunFailed ?? 0), 0), sms: { sent: s.queue.filter((q) => q.channel === "sms" && q.status !== "failed").length, failed: s.queue.filter((q) => q.channel === "sms" && q.status === "failed").length } },
        backlog: { activeAdvisorAssignments: s.assignments.length, stuckDeliveries: s.queue.filter((q) => q.status === "queued").length },
        series: Array.from({ length: 14 }, (_, i) => ({ day: new Date(Date.parse(NOW) - (13 - i) * 86_400_000).toISOString().slice(5, 10), signups: 10 + ((i * 7) % 13), plans: 4 + ((i * 5) % 9) })),
      };
    },
  };
}
