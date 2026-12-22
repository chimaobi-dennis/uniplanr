"use client";
import { useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { toggleSavedAction } from "../_actions";

export interface SavedRow { id: string; name: string; university: string; deadline?: string }
export function SavedList({ rows }: { rows: SavedRow[] }) {
  const [pending, start] = useTransition();
  return (
    <ul className="space-y-2" aria-busy={pending}>
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink/10 p-4">
          <div className="min-w-0 flex-1"><p className="font-semibold">{r.name}</p><p className="text-xs text-muted">{r.university}{r.deadline ? ` · deadline ${r.deadline}` : ""}</p></div>
          <ButtonLink size="sm" href={`/go/portal/${r.id}?from=programme`}>Add to my application</ButtonLink>
          <Button size="sm" variant="ghost" onClick={() => start(async () => { await toggleSavedAction(r.id); })}>Remove</Button>
        </li>
      ))}
    </ul>
  );
}
