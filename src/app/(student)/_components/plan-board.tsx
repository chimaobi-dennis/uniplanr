"use client";
import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Check, Lock } from "lucide-react";
import type { Guide, Step } from "@/contracts";
import { useToast } from "@/components/ui/toast";
import { completeStepAction } from "../_actions";
import { effectiveStatus, progressOf, stepsByPhase, withStepCompleted } from "../_lib/plan";
import { relativeDue } from "../_lib/format";
import { ProgressBar, StatusBadge } from "./bits";

export interface TrackView { key: string; name: string; locked: boolean; lockMessage?: string; upgradeHref?: string }

/** Steps with optimistic completion: progress moves the instant the box is ticked; the server result replaces it. */
export function PlanBoard({ guide, tracks, activeTrack, now }: { guide: Guide; tracks: TrackView[]; activeTrack: string; now: string }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [g, mark] = useOptimistic(guide, (cur: Guide, stepId: string) => withStepCompleted(cur, stepId, now));
  const track = tracks.find((t) => t.key === activeTrack) ?? tracks[0];
  const steps = g.steps.filter((s) => s.trackKey === track?.key);

  function done(s: Step) {
    start(async () => {
      mark(s.id);
      const r = await completeStepAction(guide.id, s.id);
      if (!r.ok) toast({ tone: "error", title: r.error });
    });
  }

  return (
    <div className="space-y-4" aria-busy={pending}>
      <div role="tablist" aria-label="Tracks" className="flex gap-2 overflow-x-auto pb-1">
        {tracks.map((t) => (
          <Link key={t.key} role="tab" aria-selected={t.key === track?.key} href={`?track=${t.key}`} className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold ${t.key === track?.key ? "bg-ink text-white" : "bg-ink/5"}`}>
            {t.locked && <Lock className="size-3.5" aria-hidden />}{t.name}
          </Link>
        ))}
      </div>
      {track?.locked ? (
        <div className="rounded-3xl border border-dashed border-ink/20 p-8 text-center">
          <Lock className="mx-auto mb-2 size-6" aria-hidden />
          <p className="font-semibold">{track.name} is locked</p>
          <p className="text-sm text-muted">{track.lockMessage}</p>
          {track.upgradeHref ? <Link href={track.upgradeHref} className="mt-3 inline-block rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">See Pro</Link>
            : <Link href={`/plan/${guide.id}/decisions`} className="mt-3 inline-block rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">Record your results</Link>}
        </div>
      ) : (
        <>
          <ProgressBar value={progressOf(steps)} label={`${track?.name} progress`} />
          {steps.length === 0 && <p className="text-sm text-muted">No steps in this track yet.</p>}
          {stepsByPhase(steps).map(({ phase, steps: list }) => (
            <div key={phase ?? "_"}>
              {phase && <h3 className="mb-2 mt-2 text-xs font-semibold uppercase tracking-wide text-muted">{phase.replace(/[_-]/g, " ")}</h3>}
              <ul className="space-y-2">
                {list.map((s) => {
                  const st = effectiveStatus(s, g.steps, now);
                  return (
                    <li key={s.id} className="flex items-start gap-3 rounded-2xl border border-ink/10 bg-white p-3">
                      <button type="button" onClick={() => done(s)} disabled={st === "completed" || st === "locked" || st === "skipped"} aria-label={st === "completed" ? `${s.title}: done` : `Mark “${s.title}” done`}
                        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border-2 ${st === "completed" ? "border-ink bg-ink text-white" : "border-ink/30"} disabled:opacity-50`}>
                        {st === "completed" ? <Check className="size-4" aria-hidden /> : st === "locked" ? <Lock className="size-3.5" aria-hidden /> : null}
                      </button>
                      <Link href={`/plan/${guide.id}/steps/${s.id}`} className="min-w-0 flex-1">
                        <span className={`block font-medium ${st === "completed" ? "text-muted line-through" : ""}`}>{s.title}</span>
                        <span className="text-xs text-muted">{s.due ? `${relativeDue(s.due.at, now)}` : s.optional ? "Optional" : ""}</span>
                      </Link>
                      <StatusBadge status={st} />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
