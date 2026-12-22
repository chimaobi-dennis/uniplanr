"use client";
import { useTransition } from "react";
import { Check, ExternalLink } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { confirmAddedAction } from "../_actions";
import type { PortalItem } from "@/app/go/_lib/handoff";

const LABEL = { not_started: "Not added yet", clicked: "Opened: did it work?", confirmed: "Added" } as const;

export function PortalChecklist({ items, limit }: { items: PortalItem[]; limit: number }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const confirmed = items.filter((i) => i.state === "confirmed").length;
  return (
    <div className="space-y-4" aria-busy={pending}>
      <p className="text-sm">The portal lets you add up to <strong>{limit}</strong> programmes. Added so far: <strong>{confirmed}</strong>.</p>
      {items.length > limit && <p role="alert" className="rounded-2xl bg-warning/10 p-3 text-sm">You have more than {limit} programmes. Pick which {limit} to apply to on the portal.</p>}
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.programEditionId} className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink/10 p-3">
            <span aria-hidden className={`grid size-7 place-items-center rounded-full border-2 ${i.state === "confirmed" ? "border-ink bg-ink text-white" : "border-ink/30"}`}>{i.state === "confirmed" && <Check className="size-4" />}</span>
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{i.name}</p><p className="text-xs text-muted">Code {i.code} · {LABEL[i.state]}</p></div>
            {i.state !== "confirmed" && <ButtonLink href={`/go/portal/${i.programEditionId}?from=plan`} size="sm" variant="primary">Add to my application <ExternalLink className="size-3.5" aria-hidden /></ButtonLink>}
            {i.state === "clicked" && <Button size="sm" variant="dark" onClick={() => start(async () => { const r = await confirmAddedAction(i.programEditionId, true); if (!r.ok) toast({ tone: "error", title: r.error }); })}>I added it</Button>}
            {i.state === "confirmed" && <Button size="sm" variant="ghost" onClick={() => start(async () => { await confirmAddedAction(i.programEditionId, false); })}>Undo</Button>}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Uniplanr never asks for your portal login. You sign in on the portal yourself.</p>
    </div>
  );
}
