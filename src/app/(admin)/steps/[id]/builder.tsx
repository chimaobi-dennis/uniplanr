"use client";
import { useState, useTransition } from "react";
import { ContentBlockTypes, type ContentBlock, type ContentBlockType, type StepTemplate } from "@/contracts";
import { improveTemplate, previewImpact, saveTemplateJson, simulateTrack } from "../actions";
import { moveBlock, newBlock, removeBlock } from "../../catalog/_lib/steps";

const inp = "w-full rounded border border-neutral-300 px-2 py-1 text-sm";
const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50";

export function Builder({ initial, tracks, siblingKeys }: { initial: StepTemplate; tracks: { key: string; name: string }[]; siblingKeys: string[] }) {
  const [t, setT] = useState<StepTemplate>(initial);
  const [msg, setMsg] = useState<string>("");
  const [out, setOut] = useState<string>("");
  const [drag, setDrag] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof StepTemplate>(k: K, v: StepTemplate[K]) => setT((p) => ({ ...p, [k]: v }));
  const setBlocks = (b: ContentBlock[]) => set("blocks", b);
  const editBlock = (i: number, json: string) => { try { const b = JSON.parse(json); setBlocks(t.blocks.map((x, k) => (k === i ? b : x))); setMsg(""); } catch { setMsg("Block JSON is not valid yet"); } };
  const run = (label: string, fn: () => Promise<unknown>) => start(async () => { setMsg(`${label}…`); const r = (await fn()) as { ok: boolean; data?: unknown; error?: { message: string } }; setMsg(r.ok ? `${label}: done` : `${label}: ${r.error?.message}`); if (r.ok) setOut(JSON.stringify(r.data, null, 2)); });

  return (
    <div className="grid grid-cols-[2fr_1fr] gap-4">
      <div>
        <section className="mb-4 rounded border border-neutral-200 p-3">
          <div className="grid grid-cols-3 gap-2">
            <label className="text-sm">Title<input className={inp} value={t.title} onChange={(e) => set("title", e.target.value)} /></label>
            <label className="text-sm">Track<select className={inp} value={t.trackKey} onChange={(e) => set("trackKey", e.target.value)}>{tracks.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>
            <label className="text-sm">Owner<select className={inp} value={t.owner} onChange={(e) => set("owner", e.target.value as "student" | "advisor")}><option>student</option><option>advisor</option></select></label>
            <label className="text-sm">Scope<select className={inp} value={t.scope.level} onChange={(e) => set("scope", { ...t.scope, level: e.target.value as StepTemplate["scope"]["level"] })}>{["global", "destination", "university", "program_edition", "scholarship"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="text-sm">Scope mode<select className={inp} value={t.scope.mode} onChange={(e) => set("scope", { ...t.scope, mode: e.target.value as "add" | "override" | "hide" })}><option>add</option><option>override</option><option>hide</option></select></label>
            <label className="text-sm">Scope target id / country<input className={inp} value={t.scope.targetId ?? t.scope.country ?? ""} onChange={(e) => set("scope", { ...t.scope, targetId: e.target.value || undefined })} /></label>
            <label className="text-sm">Plan gating (feature key)<input className={inp} value={t.gating.entitlement ?? ""} onChange={(e) => set("gating", { ...t.gating, entitlement: e.target.value || undefined })} /></label>
            <label className="text-sm">Needs accepted offer<select className={inp} value={String(t.gating.requiresAcceptedOffer)} onChange={(e) => set("gating", { ...t.gating, requiresAcceptedOffer: e.target.value === "true" })}><option value="false">no</option><option value="true">yes</option></select></label>
            <label className="text-sm">Optional<select className={inp} value={String(t.optional)} onChange={(e) => set("optional", e.target.value === "true")}><option value="false">no</option><option value="true">yes</option></select></label>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <label className="text-sm">Due date rule<select className={inp} value={t.dueDate.kind} onChange={(e) => set("dueDate", e.target.value === "relative_to_deadline" ? { kind: "relative_to_deadline", anchor: "program_application", offsetDays: -14 } : e.target.value === "none" ? { kind: "none" } : e.target.value === "relative_to_step" ? { kind: "relative_to_step", stepKey: siblingKeys[0] ?? "", offsetDays: 7 } : { kind: "fixed", at: { at: new Date().toISOString(), timeZone: "Europe/Stockholm" } })}>{["none", "fixed", "relative_to_deadline", "relative_to_step"].map((s) => <option key={s}>{s}</option>)}</select></label>
            {t.dueDate.kind === "relative_to_deadline" && <label className="text-sm">Offset days (negative = before)<input type="number" className={inp} value={t.dueDate.offsetDays} onChange={(e) => set("dueDate", { ...(t.dueDate as Extract<StepTemplate["dueDate"], { kind: "relative_to_deadline" }>), offsetDays: Number(e.target.value) })} /></label>}
            <label className="text-sm">Completion rule<select className={inp} value={t.completion.kind} onChange={(e) => set("completion", (e.target.value === "document_uploaded" ? { kind: "document_uploaded", documentType: "sop" } : e.target.value === "event" ? { kind: "event", eventKey: "admission_result_recorded" } : { kind: e.target.value }) as StepTemplate["completion"])}>{["manual", "form_submitted", "document_uploaded", "link_opened_confirmed", "advisor_signoff", "event"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="text-sm">Depends on<select multiple className={inp} value={t.dependencies} onChange={(e) => set("dependencies", [...e.target.selectedOptions].map((o) => o.value))}>{siblingKeys.map((k) => <option key={k}>{k}</option>)}</select></label>
          </div>
          <label className="mt-2 block text-sm">Condition (JSON, empty = always shown)
            <textarea className={`${inp} font-mono`} rows={2} defaultValue={t.conditions ? JSON.stringify(t.conditions) : ""} onChange={(e) => { try { set("conditions", e.target.value.trim() ? JSON.parse(e.target.value) : undefined); setMsg(""); } catch { setMsg("Condition JSON invalid"); } }} /></label>
        </section>

        <h2 className="mb-2 text-sm font-semibold">Content blocks (drag to reorder)</h2>
        <ol className="space-y-2">
          {t.blocks.map((b, i) => (
            <li key={b.id} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null) setBlocks(moveBlock(t.blocks, drag, i)); setDrag(null); }} className="rounded border border-neutral-300 bg-white p-2">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="cursor-grab font-medium" aria-label="Drag handle">⠿ {b.type}</span>
                <span className="space-x-1">
                  <button type="button" className={btn} onClick={() => setBlocks(moveBlock(t.blocks, i, i - 1))} aria-label="Move up">↑</button>
                  <button type="button" className={btn} onClick={() => setBlocks(moveBlock(t.blocks, i, i + 1))} aria-label="Move down">↓</button>
                  <button type="button" className={btn} onClick={() => setBlocks(removeBlock(t.blocks, i))}>Remove</button>
                </span>
              </div>
              <textarea className={`${inp} font-mono text-xs`} rows={Math.min(10, JSON.stringify(b, null, 1).split("\n").length)} defaultValue={JSON.stringify(b, null, 2)} onBlur={(e) => editBlock(i, e.target.value)} aria-label={`${b.type} block JSON`} />
            </li>
          ))}
        </ol>
        <div className="mt-2 flex flex-wrap gap-1">
          {ContentBlockTypes.map((type) => <button key={type} type="button" className={btn} onClick={() => setBlocks([...t.blocks, newBlock(type as ContentBlockType, `b${Date.now().toString(36)}`)])}>+ {type}</button>)}
        </div>
      </div>

      <aside className="space-y-3">
        <div className="rounded border border-neutral-200 p-3">
          <button type="button" className={`${btn} mr-2`} disabled={pending} onClick={() => run("Save draft", () => saveTemplateJson(JSON.stringify(t)))}>Save draft</button>
          <button type="button" className={btn} disabled={pending} onClick={() => run("Impact", () => previewImpact(t.id))}>Preview affected plans</button>
          <div className="mt-2 flex gap-2">
            <button type="button" className={btn} disabled={pending} onClick={() => run("Student preview", () => simulateTrack({ trackKey: t.trackKey, tier: "free" }))}>Student view</button>
            <button type="button" className={btn} disabled={pending} onClick={() => run("AI check", () => improveTemplate(t.id))}>AI improve/check</button>
          </div>
          <p role="status" className="mt-2 text-xs text-neutral-700">{msg}</p>
        </div>
        {out && <pre className="max-h-96 overflow-auto rounded bg-neutral-50 p-2 text-xs">{out}</pre>}
      </aside>
    </div>
  );
}
