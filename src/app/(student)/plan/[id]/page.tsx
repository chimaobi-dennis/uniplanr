import Link from "next/link";
import { PlanBoard } from "../../_components/plan-board";
import { Card, DeadlineText } from "../../_components/bits";
import { loadPlan, trackViews } from "../../_lib/load-plan";
import { timelineRows } from "../../_lib/plan";

export const metadata = { title: "Your plan · Uniplanr" };

export default async function PlanPage({ params, searchParams }: PageProps<"/plan/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadPlan(id, `/plan/${id}`);
  const { guide, editions, now } = ctx;
  const tracks = trackViews(ctx);
  const track = typeof sp.track === "string" ? sp.track : tracks[0]?.key;
  const timeline = sp.view === "timeline";
  const rows = timeline ? timelineRows(guide, now) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">Your plan</h1>
        <nav aria-label="Plan views" className="flex gap-2 text-sm font-semibold">
          <Link href={`/plan/${id}`} aria-current={!timeline ? "page" : undefined} className={`rounded-full px-4 py-2 ${!timeline ? "bg-ink text-white" : "bg-ink/5"}`}>Steps</Link>
          <Link href={`/plan/${id}?view=timeline`} aria-current={timeline ? "page" : undefined} className={`rounded-full px-4 py-2 ${timeline ? "bg-ink text-white" : "bg-ink/5"}`}>Timeline</Link>
          <Link href={`/plan/${id}/decisions`} className="rounded-full bg-ink/5 px-4 py-2">Results &amp; ranking</Link>
          <Link href={`/plan/${id}/portal`} className="rounded-full bg-ink/5 px-4 py-2">Portal checklist</Link>
        </nav>
      </div>
      {timeline ? (
        <Card title="All deadlines, all programmes">
          <ol className="space-y-3">
            {rows.map((r) => (
              <li key={r.stepId} className="flex gap-3 border-l-2 border-ink/20 pl-3">
                <div><p className={`text-sm font-medium ${r.overdue ? "text-danger" : ""}`}>{r.title}</p>
                  <p className="text-xs text-muted">{r.programEditionId ? editions.get(r.programEditionId)?.program.name : "All programmes"}{r.rank ? ` · choice ${r.rank}` : ""}</p>
                  <DeadlineText deadline={r.due} now={now} viewerTz={ctx.timeZone} /></div>
              </li>
            ))}
            {rows.length === 0 && <li className="text-sm text-muted">No dated steps yet.</li>}
          </ol>
        </Card>
      ) : (
        <PlanBoard guide={guide} tracks={tracks} activeTrack={track} now={now} />
      )}
    </div>
  );
}
