import { connection } from "next/server";
import { guardPage, getAdminRuntime } from "@/modules/admin";
import { STALE_EDITION_DAYS } from "@/modules/admin";
import { Badge, Card, PageHeader, Stat, Table, Td, money, usd } from "../../_ui";

export default async function DashboardPage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage("dashboard.read");
  const m = await getAdminRuntime().dashboard.metrics();
  const top = m.funnel[0]!.count || 1;
  const max = Math.max(...m.series.map((s) => s.signups), 1);
  return (
    <>
      <PageHeader title="Dashboard" desc={m.source === "real" ? `Live counts as of ${m.asOf.slice(0, 16).replace("T", " ")} UTC. AI cost is this calendar month; reminders are the last 30 days; ingestion failures the last 7 days; stale means a published open edition not verified in ${STALE_EDITION_DAYS} days.` : "Demo data: generated fixtures, not your database."} actions={m.source === "demo" ? <Badge tone="amber">demo data</Badge> : undefined} />
      <div className="grid grid-cols-2 gap-3 min-[1100px]:grid-cols-4">
        <Stat label="MRR" value={money(m.mrrMinor, m.currency)} hint={`${m.conversionPct}% paid conversion`} />
        <Stat label="AI cost (month)" value={usd(m.aiCost.totalMicroUsd)} hint={`${usd(m.aiCost.perActiveUserMicroUsd)} per active user`} />
        <Stat label="Reminders sent / failed" value={`${m.reminders.sent} / ${m.reminders.failed}`} hint={`SMS ${m.reminders.sms.sent} / ${m.reminders.sms.failed}`} />
        <Stat label="Ingestion" value={`${m.ingestion.queueSize} queued`} hint={`${m.ingestion.staleEditions} stale editions · ${m.ingestion.failures} failures`} />
      </div>
      <div className="mt-4 grid gap-4 min-[1100px]:grid-cols-2">
        <Card title="Funnel: link click to paid">
          <ol className="space-y-2">{m.funnel.map((f) => (
            <li key={f.stage}><div className="flex justify-between text-xs"><span>{f.stage}</span><span>{f.count}</span></div>
              <div className="h-2 rounded bg-black/5"><div className="h-2 rounded bg-ink" style={{ width: `${Math.round((f.count / top) * 100)}%` }} /></div></li>
          ))}</ol>
        </Card>
        <Card title="Last 14 days: signups">
          <div className="flex h-28 items-end gap-1" role="img" aria-label="Signups per day">{m.series.map((s) => <div key={s.day} title={`${s.day}: ${s.signups}`} className="flex-1 rounded-t bg-ink" style={{ height: `${(s.signups / max) * 100}%` }} />)}</div>
        </Card>
        <Card title="AI cost per plan">
          <Table head={["Plan", "Cost"]}>{Object.entries(m.aiCost.perPlan).map(([k, v]) => <tr key={k}><Td>{k}</Td><Td>{usd(v)}</Td></tr>)}</Table>
        </Card>
        <Card title="Operations">
          <Table head={["Queue", "Count"]}><tr><Td>Active advisor assignments</Td><Td>{m.backlog.activeAdvisorAssignments}</Td></tr><tr><Td>Messages queued for over an hour</Td><Td>{m.backlog.stuckDeliveries}</Td></tr></Table>
        </Card>
      </div>
    </>
  );
}
