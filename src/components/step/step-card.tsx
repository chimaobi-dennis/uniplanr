"use client";

import { useState } from "react";
import { CalendarClock, CheckCircle2, Circle, CircleDot, ExternalLink, Lock, TriangleAlert, FileText } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";
import { formatDeadline } from "@/components/display/format";
import type { ActionRegistry, ContentBlock, StepCardProps, StepStatus } from "./types";

const statusMeta: Record<StepStatus, { label: string; tone: BadgeTone; Icon: typeof Circle }> = {
  pending: { label: "To do", tone: "neutral", Icon: Circle },
  current: { label: "Up next", tone: "brand", Icon: CircleDot },
  completed: { label: "Done", tone: "success", Icon: CheckCircle2 },
  overdue: { label: "Overdue", tone: "danger", Icon: TriangleAlert },
  skipped: { label: "Skipped", tone: "neutral", Icon: Circle },
  locked: { label: "Locked", tone: "neutral", Icon: Lock },
};

const alertStyle = { info: "border-ink/20 bg-lilac", warning: "border-warning/40 bg-warning/10", error: "border-danger/40 bg-danger/10", success: "border-success/40 bg-success/10" } as const;

function safeHttp(url: string) {
  return /^https?:\/\//i.test(url) ? url : "#";
}

/** YouTube/Vimeo links become an embed; anything else is a plain link (we never embed arbitrary hosts). */
function embedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtube.com") && u.searchParams.get("v")) return `https://www.youtube-nocookie.com/embed/${u.searchParams.get("v")}`;
    if (u.hostname === "youtu.be") return `https://www.youtube-nocookie.com/embed${u.pathname}`;
    if (u.hostname === "vimeo.com") return `https://player.vimeo.com/video${u.pathname}`;
  } catch {}
  return null;
}

function FormBlock({ block, props }: { block: Extract<ContentBlock, { type: "form" }>; props: StepCardProps }) {
  const [values, setValues] = useState<Record<string, unknown>>(props.step.answers ?? {});
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <form
      className="space-y-4 rounded-2xl border border-ink/10 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmitForm?.(block.id, values);
      }}
    >
      {block.title && <h4 className="font-display font-semibold">{block.title}</h4>}
      {block.fields.map((f) => {
        const v = values[f.key];
        const common = { label: f.label, hint: f.helpText, required: f.required, name: f.key };
        switch (f.type) {
          case "long_text":
            return <Textarea key={f.key} {...common} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
          case "select":
            return <Select key={f.key} {...common} placeholder="Choose…" options={f.options ?? []} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
          case "multi_select":
            return (
              <fieldset key={f.key} className="space-y-2">
                <legend className="text-sm font-medium">{f.label}</legend>
                {(f.options ?? []).map((o) => {
                  const cur = (v as string[]) ?? [];
                  return <Checkbox key={o.value} label={o.label} checked={cur.includes(o.value)} onChange={(e) => set(f.key, e.target.checked ? [...cur, o.value] : cur.filter((x) => x !== o.value))} />;
                })}
              </fieldset>
            );
          case "checkbox":
            return <Checkbox key={f.key} label={f.label} hint={f.helpText} checked={!!v} onChange={(e) => set(f.key, e.target.checked)} />;
          case "file":
            return <Input key={f.key} {...common} type="file" onChange={(e) => set(f.key, e.target.files?.[0]?.name)} />;
          default: {
            const type = f.type === "text" ? "text" : f.type;
            return <Input key={f.key} {...common} type={type} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
          }
        }
      })}
      <Button type="submit" size="sm" variant="dark">Save</Button>
    </form>
  );
}

function ButtonsBlock({ block, actions, stepId }: { block: Extract<ContentBlock, { type: "buttons" }>; actions?: ActionRegistry; stepId: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {block.buttons.map((b, i) => {
        const variant = b.style === "primary" ? "primary" : b.style === "link" ? "ghost" : "outline";
        if (b.action.kind === "open_url" && !actions?.open_url) {
          // Safe default: plain link. Opens in a new tab, never submits anything for the student.
          return (
            <a key={i} href={safeHttp(b.action.url)} target="_blank" rel="noopener noreferrer" className={cn("inline-flex min-h-9 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold", variant === "primary" ? "bg-brand" : variant === "ghost" ? "underline" : "border border-ink/20")}>
              {b.label} <ExternalLink size={14} aria-hidden /> <span className="sr-only">(opens in a new tab)</span>
            </a>
          );
        }
        const handler = actions?.[b.action.kind] as ((a: typeof b.action, c: { stepId: string }) => void) | undefined;
        return (
          <Button key={i} size="sm" variant={variant} disabled={!handler} onClick={() => handler?.(b.action, { stepId })}>
            {b.label}
          </Button>
        );
      })}
    </div>
  );
}

function Block({ block, props }: { block: ContentBlock; props: StepCardProps }) {
  switch (block.type) {
    case "richText":
      return (
        <div className="space-y-2 text-sm leading-relaxed">
          {block.heading && <h4 className="font-display font-semibold">{block.heading}</h4>}
          {block.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          {block.bullets.length > 0 && <ul className="list-disc space-y-1 pl-5">{block.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
          {block.footer && <p className="text-xs text-muted">{block.footer}</p>}
        </div>
      );
    case "video": {
      const embed = embedUrl(block.url);
      return (
        <figure className="space-y-2">
          {embed ? (
            <iframe src={embed} title={block.caption ?? "Video"} loading="lazy" allowFullScreen className="aspect-video w-full rounded-2xl border-0" />
          ) : (
            <a href={safeHttp(block.url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold underline">Watch video <ExternalLink size={14} aria-hidden /></a>
          )}
          {block.caption && <figcaption className="text-xs text-muted">{block.caption}</figcaption>}
        </figure>
      );
    }
    case "alert":
      return (
        <div role={block.severity === "error" ? "alert" : "note"} className={cn("rounded-2xl border p-4 text-sm", alertStyle[block.severity])}>
          {block.title && <p className="font-semibold">{block.title}</p>}
          <p>{block.body}</p>
        </div>
      );
    case "buttons":
      return <ButtonsBlock block={block} actions={props.actions} stepId={props.step.id} />;
    case "form":
      return <FormBlock block={block} props={props} />;
    case "documentChecklist":
      return (
        <ul className="space-y-2">
          {block.items.map((it) => {
            const state = props.documentStates?.[it.documentType] ?? "todo";
            const label = props.documentLabels?.[it.documentType] ?? it.documentType;
            const writeHandler = props.actions?.write_document;
            return (
              <li key={it.documentType} className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink/10 px-4 py-3 text-sm">
                <FileText size={16} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{label}{!it.required && <span className="font-normal text-muted"> (optional)</span>}</p>
                  {(it.note || it.wordLimit || it.pageLimit) && (
                    <p className="text-xs text-muted">{[it.note, it.wordLimit && `max ${it.wordLimit} words`, it.pageLimit && `max ${it.pageLimit} pages`].filter(Boolean).join(" · ")}</p>
                  )}
                </div>
                <Badge tone={state === "done" ? "success" : state === "ready" ? "info" : "neutral"}>{state === "done" ? "Done" : state === "ready" ? "Ready" : "To do"}</Badge>
                {it.writeWithUniplanr && writeHandler && state !== "done" && (
                  <Button size="sm" variant="outline" onClick={() => writeHandler({ kind: "write_document", documentType: it.documentType }, { stepId: props.step.id })}>Write with Uniplanr</Button>
                )}
              </li>
            );
          })}
        </ul>
      );
    case "programmePicker": {
      const sel = props.programmeSelection ?? [];
      const locked = props.selectionLocked;
      const toggle = (id: string) => {
        const next = sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < (block.maxProgrammes ?? Infinity) ? [...sel, id] : sel;
        props.onProgrammeSelectionChange?.(next);
      };
      return (
        <fieldset disabled={locked} className="space-y-2">
          <legend className="text-sm font-medium">Choose up to {block.maxProgrammes} programmes{block.ranking && " (the order is your ranking)"}</legend>
          {locked && <p className="text-xs text-muted">The round deadline has passed, so your selection is locked.</p>}
          {(props.programmes ?? []).map((p) => {
            const idx = sel.indexOf(p.editionId);
            return (
              <div key={p.editionId} className="flex items-center gap-3 rounded-2xl border border-ink/10 px-4 py-3">
                <Checkbox label={<>{p.label}{p.subtitle && <span className="block text-xs font-normal text-muted">{p.subtitle}</span>}</>} checked={idx >= 0} onChange={() => toggle(p.editionId)} />
                {block.ranking && idx >= 0 && <Badge tone="brand" className="ml-auto">#{idx + 1}</Badge>}
              </div>
            );
          })}
        </fieldset>
      );
    }
    case "notes":
      return (
        <Textarea
          label={block.authorRole === "advisor" ? "Advisor notes" : "Admin notes"}
          defaultValue={block.body}
          onBlur={(e) => props.onNotesChange?.(block.id, e.target.value)}
          readOnly={!props.onNotesChange}
          rows={3}
        />
      );
    case "linkList":
      return (
        <ul className="space-y-1.5 text-sm">
          {block.links.map((l) => (
            <li key={l.url}>
              <a href={safeHttp(l.url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium underline">
                {l.label} <ExternalLink size={13} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
              </a>
              {l.verifiedAt && <span className="ml-2 text-xs text-muted">checked {formatDeadline(l.verifiedAt, "UTC", false)}</span>}
            </li>
          ))}
        </ul>
      );
  }
}

/** Renders one guide step: header (status, due date) plus its content blocks. Pure props; actions are injected. */
export function StepCard(props: StepCardProps) {
  const { step, className } = props;
  const meta = statusMeta[step.status];
  return (
    <article aria-labelledby={`step-${step.id}`} className={cn("rounded-3xl border border-ink/10 bg-white p-5 sm:p-6", step.status === "completed" && "bg-ink/[.02]", className)}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={`step-${step.id}`} className="font-display text-lg font-semibold leading-snug">{step.title}</h3>
          {step.summary && <p className="mt-1 text-sm text-muted">{step.summary}</p>}
        </div>
        <Badge tone={meta.tone}><meta.Icon size={12} aria-hidden />{meta.label}</Badge>
      </header>
      {step.due && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
          <CalendarClock size={14} aria-hidden /> {step.due.label ?? "Due"}: <span className="font-medium text-ink">{formatDeadline(step.due.at, step.due.timeZone)}</span>
        </p>
      )}
      {step.status === "locked" ? (
        <p className="mt-4 text-sm text-muted">This step unlocks once an earlier step is finished.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {step.blocks.map((b) => <Block key={b.id} block={b} props={props} />)}
        </div>
      )}
    </article>
  );
}
