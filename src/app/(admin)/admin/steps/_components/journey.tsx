import { Form } from "@/components/ui/form";
import Link from "next/link";
import type { StepTemplate } from "@/contracts";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, btn, input } from "../../catalog/_components/ui";
import { overrideStep } from "../actions";
import { LEVEL_LABEL, scopeRefOf, type MapRow, type ScopeSel } from "../_lib/scope";

export const countryName = (c: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(c) ?? c; } catch { return c; } };

export const HELP = {
  model: "Every step belongs to a scope. Global steps are what every student sees; a Country, University, Programme edition or Scholarship step adds to or replaces the broader one with the same key, and the most specific scope wins.",
  scope: "Scope is who a step applies to. Pick a scope to see exactly the list a student bound to it would get, tagged by where each step comes from.",
  mode: "Add introduces a new step. Override replaces the broader step with the same key here only. Hide removes the broader step here only. Overrides and hides are drafts until a manager publishes them.",
  publish: "Drafts never reach students. Publishing creates a new version; you choose whether existing plans get it. Publishing is a separate permission from editing.",
  empty: "No steps exist for this track at this scope yet. Steps you add at Global show for everyone; steps added at a Country, University, Programme edition or Scholarship show only there, on top of what they inherit.",
} as const;

/** The hidden fields that tell a form which scope it is acting on, and where to come back to. */
export function ScopeFields({ sel, back }: { sel: ScopeSel; back: string }) {
  return (
    <>
      <input type="hidden" name="scopeLevel" value={sel.level} />
      {sel.country && <input type="hidden" name="country" value={sel.country} />}
      {sel.targetId && <input type="hidden" name="targetId" value={sel.targetId} />}
      <input type="hidden" name="back" value={back} />
    </>
  );
}

const ORIGIN: Record<MapRow["origin"], { label: (r: MapRow, names: Record<string, string>) => string; tone: "neutral" | "good" | "warn" | "bad" }> = {
  inherited: { label: (r, n) => `Inherited from ${r.from === "global" ? "Global" : `${LEVEL_LABEL[r.from]}${scopeRefOf(r.template.scope) ? `: ${n[scopeRefOf(r.template.scope)!] ?? scopeRefOf(r.template.scope)}` : ""}`}`, tone: "neutral" },
  added: { label: () => "Added here", tone: "good" },
  overridden: { label: () => "Overridden here", tone: "warn" },
  hidden: { label: (r) => (r.from === "global" ? "Hidden" : "Hidden here"), tone: "bad" },
};

export function JourneyRows({ rows, sel, back, names, canEdit }: { rows: MapRow[]; sel: ScopeSel; back: string; names: Record<string, string>; canEdit: boolean }) {
  return (
    <ol className="space-y-2">
      {rows.map((r, n) => {
        const o = ORIGIN[r.origin];
        const t: StepTemplate = r.template;
        const readOnly = r.origin === "inherited" && sel.level !== "global";
        return (
          <li key={r.key} className="flex flex-wrap items-center gap-2 rounded border border-neutral-200 bg-white px-3 py-2 text-sm">
            <span className="w-6 text-neutral-500">{n + 1}</span>
            <span className="min-w-48 flex-1">
              <Link className={`underline ${r.origin === "hidden" ? "line-through" : ""}`} href={`/admin/steps/${t.id}`}>{t.title}</Link>
              <span className="ml-2 text-xs text-neutral-500">{t.stepType} · v{t.version}</span>
            </span>
            <Badge tone={o.tone}>{o.label(r, names)}</Badge>
            {r.pending && <Badge tone="warn">draft: students do not see it yet</Badge>}
            {canEdit && readOnly && (
              <>
                <Form action={overrideStep}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="mode" value="override" /><ScopeFields sel={sel} back={back} /><SubmitButton className={btn}>Override</SubmitButton></Form>
                <Form action={overrideStep}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="mode" value="hide" /><ScopeFields sel={sel} back={back} /><SubmitButton className={btn}>Hide here</SubmitButton></Form>
              </>
            )}
            {canEdit && r.origin === "hidden" && r.from === sel.level && <Link className={btn} href={`/admin/steps/${t.id}`}>Edit hide rule</Link>}
          </li>
        );
      })}
    </ol>
  );
}

export const selectCls = `${input} max-w-xs`;
