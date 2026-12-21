"use client";
import { useMemo, useState, useTransition } from "react";
import { Button } from "./ui";
import type { ContextInspection, DocumentCheckReport, DocumentLength, DocumentTone, UsageMeter } from "@/modules/documents";
import { checkAction, draftAction, exportAction, interviewAction, reviseAction, restoreVersionAction, saveEditAction } from "../actions";
import { LimitMeter, UsageSummary } from "./meters";
import { liveLimit, paragraphsOf, placeholdersIn } from "./measure";

type Interview = { questions: { id: string; text: string; hint?: string }[]; answers: { questionId: string; answer: string }[]; done: boolean; reused: string[] };
interface Props {
  projectId: string; title: string; status: string; aiBlocked: boolean; notice: string;
  aiPolicy: { level: string; note?: string; mustAcknowledge: boolean; aiBlocked: boolean };
  initialBody: string; hasVersion: boolean; versions: { id: string; number: number; by: string; at: string; words: number }[];
  context: ContextInspection; interview: Interview; usage: UsageMeter; limit: { wordLimit?: number; pageLimit?: number };
  tone: DocumentTone; length: DocumentLength;
}
const TABS = ["interview", "brief", "checks", "history", "knows"] as const;
const TAB_LABEL: Record<(typeof TABS)[number], string> = { interview: "Interview", brief: "Brief", checks: "Checks", history: "History", knows: "What Uniplanr knows" };

export function Workspace(p: Props) {
  const [body, setBody] = useState(p.initialBody);
  const [saved, setSaved] = useState(p.initialBody);
  const [tab, setTab] = useState<(typeof TABS)[number]>(p.hasVersion ? "checks" : "interview");
  const [tone, setTone] = useState<DocumentTone>(p.tone);
  const [length, setLength] = useState<DocumentLength>(p.length);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [report, setReport] = useState<DocumentCheckReport | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>(Object.fromEntries(p.interview.answers.map((a) => [a.questionId, a.answer])));
  const [instruction, setInstruction] = useState("");
  const [pending, start] = useTransition();
  const live = useMemo(() => liveLimit(body, p.limit.wordLimit, p.limit.pageLimit), [body, p.limit]);
  const holes = useMemo(() => placeholdersIn(body), [body]);
  const paras = useMemo(() => paragraphsOf(body), [body]);
  const dirty = body !== saved;

  const run = <T,>(fn: () => Promise<{ ok: true; data: T } | { ok: false; error: { message: string; upgrade?: { message: string } } }>, onOk: (d: T) => void, okText?: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) { onOk(r.data); if (okText) setMsg({ kind: "ok", text: okText }); } else setMsg({ kind: "error", text: r.error.message + (r.error.upgrade ? ` ${r.error.upgrade.message}` : "") });
    });
  const reload = () => window.location.reload(); // server data (versions, usage) is re-read from the page

  return (
    <main id="main" className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="lg:col-span-2">
        <h1 className="font-heading text-2xl font-semibold">{p.title}</h1>
        <p role="note" className="mt-2 rounded-xl bg-brand/20 p-3 text-sm">{p.notice}</p>
        <p className="mt-2 text-sm"><strong>University AI rule:</strong> {p.aiPolicy.level}{p.aiPolicy.note ? ` — “${p.aiPolicy.note}”` : ""}</p>
        {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={`mt-2 text-sm ${msg.kind === "error" ? "text-danger" : "text-ink"}`}>{msg.text}</p>}
      </div>

      <section aria-label="Guide" className="space-y-4">
        <div role="tablist" aria-label="Writing guide" className="flex flex-wrap gap-2">
          {TABS.map((t) => <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} onClick={() => setTab(t)} className={`rounded-full border px-3 py-1 text-sm ${tab === t ? "bg-ink text-white" : "border-ink/20"}`}>{TAB_LABEL[t]}</button>)}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="rounded-xl border border-ink/10 p-4">
          {tab === "interview" && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => interviewAction(p.projectId, Object.entries(answers).map(([questionId, answer]) => ({ questionId, answer }))), () => reload(), "Answers saved to your private story bank."); }}>
              <p className="text-sm text-ink/70">A few real stories make a draft that sounds like you. Uniplanr will not invent experience: anything you skip becomes a [placeholder].</p>
              {p.interview.questions.map((q) => (
                <label key={q.id} className="block text-sm"><span className="font-medium">{q.text}</span>
                  {p.interview.reused.includes(q.id) && <span className="ml-2 rounded-full bg-ink/5 px-2 text-xs">from your story bank</span>}
                  {q.hint && <span className="block text-ink/60">{q.hint}</span>}
                  <textarea className="mt-1 w-full rounded-lg border border-ink/20 p-2" rows={3} value={answers[q.id] ?? ""} maxLength={4000} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
                </label>))}
              <Button type="submit" loading={pending}>Save answers</Button>
            </form>
          )}
          {tab === "brief" && (
            <dl className="space-y-3 text-sm">{p.context.sections.filter((s) => ["target", "rules", "criteria"].includes(s.id)).map((s) => (
              <div key={s.id}><dt className="font-semibold">{s.title}</dt>{s.items.map((i, k) => <dd key={k} className="mt-1"><span className="text-ink/60">{i.label}: </span>{i.value}{i.source && <> (<a className="underline" href={i.source}>source</a>)</>}</dd>)}</div>))}</dl>
          )}
          {tab === "checks" && (
            <div className="space-y-3 text-sm">
              <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => checkAction(p.projectId), setReport)}>Run checks</Button>
              {report ? (
                <ul className="space-y-2">
                  <li>{report.withinLimit ? "✓ Within the limit" : "✗ Over the limit"} ({report.wordCount} words)</li>
                  <li>{report.unverifiedProgramFacts.length ? `✗ Programme facts not found in the catalogue: ${report.unverifiedProgramFacts.join("; ")}` : "✓ Every programme fact matches the catalogue"}</li>
                  <li>{report.unsupportedPersonalClaims.length ? `✗ Details that are not in your profile or answers: ${report.unsupportedPersonalClaims.join("; ")}` : "✓ No details beyond what you told us"}</li>
                  <li>{report.placeholders.length ? `✗ ${report.placeholders.length} placeholder(s) to fill` : "✓ No placeholders left"}</li>
                  {report.consistency.map((c, i) => <li key={i}>✗ {c.issue}</li>)}
                  {report.criteria.map((c) => <li key={c.criterion}>{c.addressed ? "✓" : "✗"} {c.criterion}{c.note ? ` — ${c.note}` : ""}</li>)}
                  {report.injectionFlags.length > 0 && <li>Some uploaded text looked like instructions and was ignored.</li>}
                </ul>) : <p className="text-ink/70">Checks compare your draft with the programme record, the limit and your own details.</p>}
            </div>
          )}
          {tab === "history" && (
            <ol className="space-y-2 text-sm">{[...p.versions].reverse().map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-2"><span>v{v.number} · {v.by} · {v.words} words · {new Date(v.at).toLocaleString()}</span>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => restoreVersionAction(p.projectId, v.id), () => reload(), `Restored v${v.number} as a new version.`)}>Restore</Button></li>))}
              {!p.versions.length && <li className="text-ink/70">No versions yet.</li>}</ol>
          )}
          {tab === "knows" && (
            <div className="space-y-3 text-sm">
              <p className="text-ink/70">This is everything Uniplanr uses for this document (version {p.context.version}).</p>
              {p.context.sections.map((s) => <div key={s.id}><p className="font-semibold">{s.title}</p><ul className="ml-4 list-disc">{s.items.map((i, k) => <li key={k}>{i.label}: {i.value}</li>)}</ul></div>)}
              <p className="rounded-lg bg-ink/5 p-2">Never sent to the writing assistant: {p.context.neverSent.join(", ")}.</p>
            </div>
          )}
        </div>
        <UsageSummary usage={p.usage} />
      </section>

      <section aria-label="Editor" className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">Tone<select className="mt-1 block rounded-lg border border-ink/20 p-2" value={tone} onChange={(e) => setTone(e.target.value as DocumentTone)}>{["formal", "warm", "direct", "academic"].map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="text-sm">Length<select className="mt-1 block rounded-lg border border-ink/20 p-2" value={length} onChange={(e) => setLength(e.target.value as DocumentLength)}>{["shorter", "same", "longer"].map((t) => <option key={t}>{t}</option>)}</select></label>
          <Button disabled={p.aiBlocked || pending} loading={pending} onClick={() => run(() => draftAction(p.projectId, { tone, length }), () => reload(), "Draft ready. Edit it so it is truly yours.")}>{p.hasVersion ? "Regenerate (uses a revision)" : "Generate first draft"}</Button>
        </div>
        {p.aiBlocked && <p className="text-sm text-danger">AI drafting is turned off because the university does not allow it. Write it yourself using the template.</p>}
        <label className="block text-sm font-medium" htmlFor="editor">Your document</label>
        <textarea id="editor" className="min-h-[22rem] w-full rounded-xl border border-ink/20 p-3 font-body text-sm leading-6" value={body} onChange={(e) => setBody(e.target.value)} spellCheck />
        <LimitMeter status={live} />
        {holes.length > 0 && <p className="text-sm" role="status">{holes.length} placeholder(s) need your real details: {holes.map((h) => <mark key={h} className="mr-1 rounded bg-amber-200 px-1">{h}</mark>)}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="dark" disabled={!dirty || pending} onClick={() => run(() => saveEditAction(p.projectId, body), () => setSaved(body), "Saved as a new version.")}>{dirty ? "Save version" : "Saved"}</Button>
          <Button variant="outline" disabled={pending || dirty} onClick={() => run(() => exportAction(p.projectId, "pdf"), (d) => { window.open(d.url, "_blank"); if (d.warnings.length) setMsg({ kind: "ok", text: d.warnings.join(" ") }); else if (d.markedReady) setMsg({ kind: "ok", text: "Exported and marked ready in your plan." }); })}>Export PDF</Button>
          <Button variant="outline" disabled={pending || dirty} onClick={() => run(() => exportAction(p.projectId, "docx"), (d) => { window.open(d.url, "_blank"); if (d.warnings.length) setMsg({ kind: "ok", text: d.warnings.join(" ") }); else if (d.markedReady) setMsg({ kind: "ok", text: "Exported and marked ready in your plan." }); })}>Export DOCX</Button>
        </div>
        {dirty && <p className="text-xs text-ink/60">Save your changes before exporting.</p>}
        {p.hasVersion && (
          <details className="rounded-xl border border-ink/10 p-3"><summary className="cursor-pointer text-sm font-semibold">Improve a paragraph</summary>
            <label className="mt-2 block text-sm">What should change?<input className="mt-1 w-full rounded-lg border border-ink/20 p-2" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. make it more specific" /></label>
            <ol className="mt-2 space-y-2">{paras.map((t, i) => (
              <li key={i} className="flex gap-2 text-sm"><span className="flex-1 text-ink/80">{t.slice(0, 140)}{t.length > 140 ? "…" : ""}</span>
                <Button size="sm" variant="outline" disabled={pending || dirty || !instruction.trim()} onClick={() => run(() => reviseAction(p.projectId, instruction, { tone, length, paragraphIndex: i }), () => reload(), "Paragraph improved. Review it before keeping it.")}>Improve</Button></li>))}</ol>
            <Button size="sm" className="mt-2" variant="outline" disabled={pending || dirty || !instruction.trim()} onClick={() => run(() => reviseAction(p.projectId, instruction, { tone, length }), () => reload(), "Revised.")}>Revise whole document</Button>
          </details>
        )}
      </section>
    </main>
  );
}
