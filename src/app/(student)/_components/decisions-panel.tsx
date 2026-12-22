"use client";
import { useTransition } from "react";
import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { acceptOfferAction, moveProgramAction, setOutcomeAction, type ActionResult } from "../_actions";
import { OUTCOMES, type Outcome } from "../_lib/decisions";

export interface DecisionRow { id: string; name: string; university: string; rank: number; outcome: Outcome; accepted: boolean }

export function DecisionsPanel({ guideId, rows, locked, lockReason }: { guideId: string; rows: DecisionRow[]; locked: boolean; lockReason: string }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) => start(async () => { const r = await fn(); if (!r.ok) toast({ tone: "error", title: r.error }); });
  const hasAccepted = rows.some((r) => r.accepted);

  return (
    <div className="space-y-8" aria-busy={pending}>
      <section id="ranking" aria-labelledby="rank-h" className="space-y-3">
        <h2 id="rank-h" className="font-display text-lg font-semibold">Your ranking</h2>
        {locked && <p className="flex items-center gap-2 rounded-2xl bg-ink/5 p-3 text-sm"><Lock className="size-4" aria-hidden />{lockReason}</p>}
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-3 rounded-2xl border border-ink/10 p-3">
              <span className="grid size-8 place-items-center rounded-full bg-ink text-sm font-bold text-white" aria-label={`Choice ${r.rank}`}>{r.rank}</span>
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.name}</p><p className="truncate text-xs text-muted">{r.university}</p></div>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" disabled={locked || i === 0} aria-label={`Move ${r.name} up`} onClick={() => run(() => moveProgramAction(guideId, r.id, -1))}><ArrowUp className="size-4" aria-hidden /></Button>
                <Button variant="outline" size="sm" disabled={locked || i === rows.length - 1} aria-label={`Move ${r.name} down`} onClick={() => run(() => moveProgramAction(guideId, r.id, 1))}><ArrowDown className="size-4" aria-hidden /></Button>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="res-h" className="space-y-3">
        <h2 id="res-h" className="font-display text-lg font-semibold">Admission results</h2>
        <p className="text-sm text-muted">Record each result when you get it. Accept one offer to unlock Visa and Pre-arrival.</p>
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="space-y-3 rounded-2xl border border-ink/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{r.name}</p>{r.accepted && <Badge tone="success">Accepted</Badge>}</div>
              <fieldset><legend className="sr-only">Result for {r.name}</legend>
                <div className="flex flex-wrap gap-2">
                  {OUTCOMES.map((o) => (
                    <label key={o.value} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${r.outcome === o.value ? "border-ink bg-ink text-white" : "border-ink/20"}`}>
                      <input type="radio" className="sr-only" name={`out-${r.id}`} checked={r.outcome === o.value} onChange={() => run(() => setOutcomeAction(guideId, r.id, o.value))} />{o.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {r.outcome === "admitted" && !r.accepted && (
                <Button variant="primary" size="sm" onClick={() => run(() => acceptOfferAction(guideId, r.id))}>{hasAccepted ? "Accept this one instead" : "Accept this offer"}</Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
