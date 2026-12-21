import type { Card } from "./types";
import { ProgrammeCard } from "./cards";

type D = Record<string, unknown>;
const last = (cards: Card[], pick: (c: Card) => boolean) => [...cards].reverse().find((c) => c.result.ok && pick(c));

/** Profile → matches → plan, rebuilt from the tool cards so it is live and survives a reload. */
export function SidePanelContent({ cards }: { cards: Card[] }) {
  const prof = last(cards, (c) => c.tool === "getProfile");
  const upd = last(cards, (c) => c.tool === "updateProfile");
  const profile = ((prof?.result.data ?? null) as D | null)?.profile as D | undefined;
  const meta = (upd ?? prof)?.result.data as { score?: number; missing?: string[] } | undefined;
  const matches = (last(cards, (c) => c.tool === "matchPrograms")?.result.data as { matches?: D[] } | undefined)?.matches ?? [];
  const guide = (last(cards, (c) => c.tool === "createGuide" || c.tool === "getGuide" || c.tool === "completeStep")?.result.data ?? null) as { steps?: unknown; next?: { stepId: string; title: string }[] } | null;
  const academic = (profile?.academic ?? {}) as { highestDegree?: { level?: string; field?: string }; grade?: { value: number; scale: string } };
  return (
    <div className="space-y-6 p-4 text-sm">
      <section aria-labelledby="sp-profile">
        <h2 id="sp-profile" className="font-display text-base font-semibold">1. Your profile</h2>
        {meta?.score !== undefined ? (
          <>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={meta.score} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completeness"><div className="h-full bg-brand-strong" style={{ width: `${meta.score}%` }} /></div>
            {academic.highestDegree?.level && <p className="mt-2">{academic.highestDegree.level}{academic.highestDegree.field ? ` · ${academic.highestDegree.field}` : ""}{academic.grade ? ` · grade ${academic.grade.value} (${academic.grade.scale})` : ""}</p>}
            {!!meta.missing?.length && <p className="mt-1 text-muted">Still to add: {meta.missing.slice(0, 3).join(", ")}</p>}
          </>
        ) : <p className="mt-1 text-muted">Tell me about your degree and I&apos;ll fill this in.</p>}
      </section>
      <section aria-labelledby="sp-matches">
        <h2 id="sp-matches" className="font-display text-base font-semibold">2. Matches</h2>
        {matches.length ? <div className="mt-2 space-y-2">{matches.slice(0, 3).map((m) => <ProgrammeCard key={String(m.editionId)} p={m} />)}</div> : <p className="mt-1 text-muted">Matches appear once I know your degree, grade and English.</p>}
      </section>
      <section aria-labelledby="sp-plan">
        <h2 id="sp-plan" className="font-display text-base font-semibold">3. Your plan</h2>
        {guide ? <ul className="mt-2 list-disc pl-5">{(guide.next ?? []).map((s) => <li key={s.stepId}>{s.title}</li>)}</ul> : <p className="mt-1 text-muted">Pick programmes and I&apos;ll build your dated Application Guide.</p>}
      </section>
    </div>
  );
}
