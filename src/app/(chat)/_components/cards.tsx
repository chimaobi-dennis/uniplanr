import type { Card } from "./types";

type D = Record<string, unknown>;
const fmt = (d?: { at: string; timeZone: string }) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: d.timeZone }).format(new Date(d.at)) + ` (${d.timeZone})` : "No date yet");
const verdictLabel: Record<string, string> = { eligible: "You meet the requirements", likely: "Likely eligible", unclear: "We can't tell yet", not_eligible: "Not eligible yet" };
const verdictTone: Record<string, string> = { eligible: "bg-emerald-50 text-emerald-800", likely: "bg-lilac text-ink", unclear: "bg-amber-50 text-amber-900", not_eligible: "bg-red-50 text-red-800" };

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-ink/10 bg-white text-sm">
      <header className="border-b border-ink/10 px-4 py-2 font-medium">{title}</header>
      <div className="space-y-3 p-4">{children}</div>
    </section>
  );
}

export function ProgrammeCard({ p }: { p: D }) {
  const verdict = p.verdict as string | undefined;
  const reasons = (p.fitReasons as { text: string }[] | undefined) ?? [];
  const unmet = (p.unmet as { kind: string; status: string }[] | undefined) ?? [];
  const missing = (p.whatIsMissing as string[] | undefined) ?? [];
  const needsVerify = (p.needsVerification as string[] | undefined) ?? [];
  return (
    <article className="rounded-xl border border-ink/10 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-semibold">{String(p.programme)}</h4>
          <p className="text-muted">{String(p.university)}{p.city ? `, ${String(p.city)}` : ""} · {String(p.intake)}</p>
        </div>
        {verdict && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${verdictTone[verdict] ?? ""}`}>{verdictLabel[verdict] ?? verdict}</span>}
      </div>
      <p className="mt-2 text-muted">Apply by {fmt(p.applicationDeadline as never)}</p>
      {reasons.length > 0 && <ul className="mt-2 list-disc pl-5">{reasons.slice(0, 3).map((r, i) => <li key={i}>{r.text}</li>)}</ul>}
      {(missing.length > 0 || unmet.length > 0) && <p className="mt-2 text-amber-900">To check or fix: {missing.length ? missing.join("; ") : unmet.map((u) => `${u.kind} (${u.status})`).join("; ")}</p>}
      {needsVerify.length > 0 && <p className="mt-2 text-xs text-muted">Please verify on the official page: {needsVerify.join(", ")}.</p>}
    </article>
  );
}

export function ToolResultCard({ card }: { card: Card }) {
  const { result } = card;
  const d = (result.data ?? {}) as D;
  if (!result.ok && result.upgrade) return <UpgradeCard hint={result.upgrade} />;
  if (!result.ok) return null;
  switch (result.ui) {
    case "match_cards": {
      const list = ((d.matches ?? d.programmes ?? d.compare ?? (d.programme ? [d] : [])) as D[]) ?? [];
      if (!list.length) return <Shell title="Programmes"><p>No programmes found for that.</p></Shell>;
      return <Shell title={d.matches ? "Your matches" : "Programmes"}>{list.map((p) => <ProgrammeCard key={String(p.editionId)} p={p} />)}</Shell>;
    }
    case "step_card": {
      const steps = ((d.next ?? d.steps) as { stepId: string; title: string; due?: { at: string; timeZone: string }; status?: string }[] | undefined) ?? [];
      const title = d.completed ? `Done: ${String(d.completed)}` : d.title ? String(d.title) : "Your Application Guide";
      return <Shell title={title}>{steps.length ? <ol className="space-y-2">{steps.slice(0, 6).map((s) => <li key={s.stepId} className="flex justify-between gap-3"><span>{s.title}</span><span className="shrink-0 text-muted">{fmt(s.due)}</span></li>)}</ol> : <p>{d.completed ? "Nice work." : "Step details are above."}</p>}</Shell>;
    }
    case "deadline_timeline": {
      const items = (d.deadlines as { stepId: string; title?: string; at: string; timeZone: string }[]) ?? [];
      return <Shell title="Upcoming deadlines">{items.length ? <ol className="space-y-2">{items.map((s) => <li key={s.stepId} className="flex justify-between gap-3"><span>{s.title ?? "Step"}</span><span className="shrink-0 text-muted">{fmt(s)}</span></li>)}</ol> : <p>Nothing due in that window.</p>}</Shell>;
    }
    case "document_editor":
      return <Shell title="Document"><p>{d.questions ? "A few questions before we draft:" : "Your draft is ready to review."}</p>{Array.isArray(d.questions) && <ul className="list-disc pl-5">{(d.questions as string[]).map((q) => <li key={q}>{q}</li>)}</ul>}{typeof d.editorUrl === "string" && <a className="inline-block rounded-full bg-ink px-4 py-2 text-white" href={d.editorUrl}>Open the editor</a>}</Shell>;
    default:
      return null;
  }
}

export function UpgradeCard({ hint }: { hint: { message: string; requiredPlan: string } }) {
  return (
    <aside aria-label="Upgrade" className="rounded-2xl border border-ink/10 bg-lilac p-4 text-sm">
      <p>{hint.message}</p>
      <a className="mt-2 inline-block font-medium underline" href="/pricing">See the {hint.requiredPlan === "pro" ? "Pro" : "Premium"} plan</a>
    </aside>
  );
}
