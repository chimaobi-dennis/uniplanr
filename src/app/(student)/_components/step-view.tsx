"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Info, XCircle } from "lucide-react";
import type { ButtonAction, ContentBlock, Step } from "@/contracts";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { completeStepAction, submitFormAction } from "../_actions";
import { resolveAction, safeExternalHref, type ResolvedAction } from "../_lib/actions";

export interface DocRow { documentType: string; label: string; required: boolean; wordLimit?: number; pageLimit?: number; note?: string; writeWithUniplanr: boolean; aiNote?: string; href?: string; status?: "missing" | "drafting" | "ready" | "uploaded" }
export interface StepViewProps {
  guideId: string;
  step: Step;
  /** Rows for documentChecklist blocks (resolved on the server from the target edition when fromTarget). */
  docRows: Record<string, DocRow[]>;
  /** Programmes for the programmePicker block, in rank order. */
  programmes: { id: string; name: string; rank: number; code?: string }[];
  selectionLocked: boolean;
  fallbackEditionId?: string;
}

const ICONS = { info: Info, warning: AlertTriangle, error: XCircle, success: CheckCircle2 } as const;
const TONE = { info: "bg-lilac", warning: "bg-warning/10", error: "bg-danger/10", success: "bg-success/10" } as const;

export function StepView(props: StepViewProps) {
  const { guideId, step, docRows, programmes, selectionLocked } = props;
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [status, setStatus] = useOptimistic(step.status, (_s: Step["status"], n: Step["status"]) => n);

  const live: Step = { ...step, status };
  function markDone() {
    start(async () => {
      setStatus("completed");
      const r = await completeStepAction(guideId, step.id);
      toast(r.ok ? { tone: "success", title: "Step done" } : { tone: "error", title: r.error });
    });
  }
  const run = (a: ButtonAction): ResolvedAction => resolveAction(a, { step: live, guideId, fallbackEditionId: props.fallbackEditionId });

  return (
    <div className="space-y-4" aria-busy={pending}>
      {step.blocks.map((b) => (
        <Block key={b.id} block={b} run={run} onDone={markDone} pending={pending} ctx={{ guideId, step, docRows, programmes, selectionLocked }} />
      ))}
      {!step.blocks.some((b) => b.type === "buttons" && b.buttons.some((x) => x.action.kind === "mark_done")) && (
        <Button onClick={markDone} disabled={status === "completed" || status === "locked" || pending} variant={status === "completed" ? "outline" : "dark"}>
          {status === "completed" ? "Done" : "Mark as done"}
        </Button>
      )}
    </div>
  );
}

function Block({ block, run, onDone, pending, ctx }: { block: ContentBlock; run: (a: ButtonAction) => ResolvedAction; onDone: () => void; pending: boolean; ctx: Omit<StepViewProps, "fallbackEditionId"> }) {
  switch (block.type) {
    case "richText":
      return (
        <div className="space-y-2">
          {block.heading && <h2 className="font-display text-lg font-semibold">{block.heading}</h2>}
          {block.paragraphs.map((p, i) => <p key={i} className="text-sm leading-relaxed">{p}</p>)}
          {block.bullets.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{block.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
          {block.footer && <p className="text-xs text-muted">{block.footer}</p>}
        </div>
      );
    case "video": {
      const href = safeExternalHref(block.url);
      return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold underline">Watch: {block.caption ?? "video"} <ExternalLink className="size-3.5" aria-hidden /></a> : null;
    }
    case "alert": {
      const Icon = ICONS[block.severity];
      return (
        <div role={block.severity === "error" ? "alert" : "note"} className={`flex gap-3 rounded-2xl p-4 ${TONE[block.severity]}`}>
          <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="text-sm">{block.title && <p className="font-semibold">{block.title}</p>}<p>{block.body}</p></div>
        </div>
      );
    }
    case "buttons":
      return (
        <div className="flex flex-wrap gap-2">
          {block.buttons.map((b, i) => <ActionButton key={i} label={b.label} style={b.style} action={run(b.action)} onDone={onDone} pending={pending} />)}
        </div>
      );
    case "form":
      return <StepForm guideId={ctx.guideId} stepId={ctx.step.id} block={block} answers={ctx.step.answers} />;
    case "documentChecklist": {
      const rows: DocRow[] = block.fromTarget ? ctx.docRows[block.id] ?? [] : block.items.map((i) => ({ documentType: i.documentType, label: i.documentType.replace(/_/g, " "), required: i.required, wordLimit: i.wordLimit, pageLimit: i.pageLimit, note: i.note, writeWithUniplanr: i.writeWithUniplanr }));
      return (
        <ul className="divide-y divide-ink/10 rounded-2xl border border-ink/10" aria-label="Documents">
          {rows.length === 0 && <li className="p-4 text-sm text-muted">No documents listed for this programme yet.</li>}
          {rows.map((r) => (
            <li key={r.documentType} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-semibold capitalize">{r.label} <span className="text-xs font-normal text-muted">{r.required ? "Required" : "Optional"}</span>{r.status && r.status !== "missing" && <span className="ml-2 rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">{r.status === "drafting" ? "In progress" : r.status === "ready" ? "Ready" : "Uploaded"}</span>}</p>
                <p className="text-xs text-muted">{[r.wordLimit && `${r.wordLimit} words max`, r.pageLimit && `${r.pageLimit} pages max`, r.note].filter(Boolean).join(" · ")}</p>
                {r.aiNote && <p className="mt-1 text-xs text-warning">{r.aiNote}</p>}
              </div>
              {r.writeWithUniplanr && r.href && <ButtonLink href={r.href} variant="primary" size="sm">{r.status === "drafting" || r.status === "ready" ? "Open draft" : "Write with Uniplanr"}</ButtonLink>}
            </li>
          ))}
        </ul>
      );
    }
    case "programmePicker":
      return (
        <div className="rounded-2xl border border-ink/10 p-4">
          <p className="mb-2 text-sm font-semibold">Your programmes (up to {block.maxProgrammes}){ctx.selectionLocked && " · locked after the round deadline"}</p>
          <ol className="space-y-1 text-sm">{ctx.programmes.map((p) => <li key={p.id}>{p.rank}. {p.name}</li>)}</ol>
          {!ctx.selectionLocked && <Link href={`/plan/${ctx.guideId}/decisions#ranking`} className="mt-3 inline-block text-sm font-semibold underline">Change order</Link>}
        </div>
      );
    case "notes":
      return <div className="rounded-2xl border-l-4 border-ink bg-ink/5 p-4 text-sm"><p className="text-xs font-semibold uppercase text-muted">Note from your {block.authorRole}</p><p>{block.body}</p></div>;
    case "linkList":
      return (
        <ul className="space-y-1 text-sm">
          {block.links.map((l) => { const href = safeExternalHref(l.url); return href ? <li key={l.url}><a className="font-semibold underline" href={href} target="_blank" rel="noopener noreferrer">{l.label}</a>{l.verifiedAt && <span className="text-xs text-muted"> · checked {l.verifiedAt.slice(0, 10)}</span>}</li> : null; })}
        </ul>
      );
  }
}

function ActionButton({ label, style, action, onDone, pending }: { label: string; style: "primary" | "secondary" | "link"; action: ResolvedAction; onDone: () => void; pending: boolean }) {
  const variant = style === "primary" ? "primary" : style === "link" ? "ghost" : "outline";
  if (action.type === "disabled") return <Button variant={variant} disabled title={action.reason}>{label}</Button>;
  if (action.type === "mark_done") return <Button variant={variant} onClick={onDone} disabled={pending}>{label}</Button>;
  if (action.type === "record_decision") return <ButtonLink href={action.href} variant={variant}>{label}</ButtonLink>;
  if (action.external) return <a href={action.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border border-ink/20 px-5 py-2.5 text-sm font-semibold">{label}<ExternalLink className="size-3.5" aria-hidden /></a>;
  return <ButtonLink href={action.href} variant={variant}>{label}</ButtonLink>;
}

function StepForm({ guideId, stepId, block, answers }: { guideId: string; stepId: string; block: Extract<ContentBlock, { type: "form" }>; answers: Record<string, unknown> }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [vals, setVals] = useState<Record<string, unknown>>(() => ({ ...answers }));
  const set = (k: string, v: unknown) => setVals((p) => ({ ...p, [k]: v }));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await submitFormAction(guideId, stepId, block.id, vals);
      if (r.ok) { setErrors({}); toast({ tone: "success", title: "Saved" }); } else { setErrors(r.fieldErrors ?? {}); toast({ tone: "error", title: r.error }); }
    });
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-ink/10 p-4" noValidate>
      {block.title && <h2 className="font-display text-lg font-semibold">{block.title}</h2>}
      {block.fields.map((f) => {
        const common = { label: f.label + (f.required ? " *" : ""), hint: f.helpText, error: errors[f.key] };
        const v = vals[f.key];
        switch (f.type) {
          case "long_text": return <Textarea key={f.key} {...common} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)} />;
          case "select": return <Select key={f.key} {...common} placeholder="Choose" options={f.options ?? []} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)} />;
          case "multi_select": return (
            <fieldset key={f.key}><legend className="mb-1 text-sm font-medium">{common.label}</legend>
              {(f.options ?? []).map((o) => <Checkbox key={o.value} label={o.label} checked={Array.isArray(v) && v.includes(o.value)} onChange={(e) => set(f.key, e.target.checked ? [...(Array.isArray(v) ? v : []), o.value] : (Array.isArray(v) ? v : []).filter((x) => x !== o.value))} />)}
              {errors[f.key] && <p role="alert" className="text-xs text-danger">{errors[f.key]}</p>}</fieldset>);
          case "checkbox": return <Checkbox key={f.key} label={f.label} hint={f.helpText} checked={v === true} onChange={(e) => set(f.key, e.target.checked)} />;
          case "file": return <p key={f.key} className="text-sm text-muted">{f.label}: upload from the Documents page.</p>;
          default: return <Input key={f.key} {...common} type={f.type === "number" ? "number" : f.type === "email" ? "email" : f.type === "date" ? "date" : f.type === "time" ? "time" : "text"} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)} />;
        }
      })}
      <Button type="submit" variant="dark" loading={pending}>Save</Button>
    </form>
  );
}
