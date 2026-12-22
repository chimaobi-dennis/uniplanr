import Link from "next/link";
import { notFound } from "next/navigation";
import { apis } from "@/app/(student)/_lib/apis";
import { StepView } from "../../../../_components/step-view";
import { DeadlineText, StatusBadge } from "../../../../_components/bits";
import { docRowsFor, loadPlan, roundDeadline } from "../../../../_lib/load-plan";
import { effectiveStatus, trackLock } from "../../../../_lib/plan";
import { isSelectionLocked } from "../../../../_lib/decisions";

export default async function StepPage({ params }: PageProps<"/plan/[id]/steps/[stepId]">) {
  const { id, stepId } = await params;
  const ctx = await loadPlan(id, `/plan/${id}/steps/${stepId}`);
  const { guide, editions, now } = ctx;
  const step = guide.steps.find((s) => s.id === stepId);
  if (!step) notFound();
  const track = guide.tracks.find((t) => t.key === step.trackKey);
  const lock = track ? trackLock(track, guide, ctx.entitlements) : { locked: false as const };
  const status = lock.locked ? "locked" : effectiveStatus(step, guide.steps, now);
  const programmes = [...guide.programs].sort((a, b) => a.rank - b.rank).map((p) => ({ id: p.programEditionId, rank: p.rank, name: editions.get(p.programEditionId)?.program.name ?? p.programEditionId }));
  const programName = step.context.programEditionId ? editions.get(step.context.programEditionId)?.program.name : undefined;

  return (
    <article className="mx-auto max-w-2xl space-y-5">
      <Link href={`/plan/${id}?track=${step.trackKey}`} className="text-sm font-semibold underline">← {track?.name ?? "Plan"}</Link>
      <header className="space-y-2">
        <div className="flex items-center gap-2"><StatusBadge status={status} />{programName && <span className="text-xs text-muted">{programName}</span>}</div>
        <h1 className="font-display text-2xl font-semibold">{step.title}</h1>
        {step.due && <DeadlineText deadline={step.due} now={now} viewerTz={ctx.timeZone} />}
      </header>
      {lock.locked ? <p className="rounded-2xl bg-ink/5 p-4 text-sm">{lock.message}</p> : (
        <StepView guideId={id} step={{ ...step, status }} docRows={docRowsFor(step, editions, step.context.programEditionId ? await (await apis()).documents.checklist(ctx.userId, { type: "program_edition", id: step.context.programEditionId }).catch(() => []) : [])} programmes={programmes}
          selectionLocked={isSelectionLocked(guide, roundDeadline(editions), now)} fallbackEditionId={guide.programs.find((p) => p.rank === 1)?.programEditionId} />
      )}
      {step.advisorNotes.length > 0 && (
        <section aria-label="Advisor notes" className="space-y-2">{step.advisorNotes.map((n, i) => <p key={i} className="rounded-2xl border-l-4 border-ink bg-ink/5 p-3 text-sm">{n.body}</p>)}</section>
      )}
      {status === "overdue" && !ctx.entitlements.features.advisor && <p className="text-sm text-muted">Stuck? <Link className="font-semibold underline" href="/pricing?from=stuck">Get a human advisor</Link>.</p>}
    </article>
  );
}
