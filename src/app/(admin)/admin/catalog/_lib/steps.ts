import { AppError, StepTemplateSchema, type ContentBlock, type ContentBlockType, type StepTemplate } from "@/contracts";

/** Pure ops behind the drag-and-drop editor (the client just calls these and posts the result). */
export function moveBlock<T>(blocks: T[], from: number, to: number): T[] {
  if (from < 0 || from >= blocks.length || to < 0 || to >= blocks.length) return blocks;
  const next = blocks.slice();
  const [b] = next.splice(from, 1);
  next.splice(to, 0, b);
  return next;
}
export const removeBlock = <T,>(blocks: T[], i: number): T[] => blocks.filter((_, k) => k !== i);
export const insertBlock = <T,>(blocks: T[], i: number, b: T): T[] => [...blocks.slice(0, i), b, ...blocks.slice(i)];

/**
 * Starter block per type (ids are generated). Drafts may be incomplete while editing (e.g. a video with no URL yet);
 * `validateTemplate` is the gate on save-for-review and publish.
 */
export function newBlock(type: ContentBlockType, id: string): ContentBlock {
  const seeds: Record<ContentBlockType, Record<string, unknown>> = {
    richText: { heading: "", paragraphs: [""], bullets: [] },
    video: { url: "", caption: "" },
    alert: { severity: "info", body: "" },
    buttons: { buttons: [{ label: "Open", style: "primary", action: { kind: "open_url", url: "" } }] },
    form: { title: "", fields: [{ key: "answer", type: "text", label: "Question", required: false }] },
    documentChecklist: { items: [], fromTarget: true },
    programmePicker: { maxProgrammes: 4, ranking: true, lockAfterDeadline: true },
    notes: { authorRole: "advisor", body: "" },
    linkList: { links: [] },
  };
  return { id, type, ...seeds[type] } as unknown as ContentBlock;
}

/** Validation every save and publish goes through; returns human-readable problems. */
export function validateTemplate(t: unknown): { ok: true; template: StepTemplate } | { ok: false; problems: string[] } {
  const r = StepTemplateSchema.safeParse(t);
  if (!r.success) return { ok: false, problems: r.error.issues.map((i) => `${i.path.join(".") || "template"}: ${i.message}`) };
  const problems: string[] = [];
  if (r.data.dependencies.includes(r.data.key)) problems.push("A step cannot depend on itself");
  if (r.data.status === "published" && r.data.blocks.length === 0) problems.push("A published step needs at least one block");
  return problems.length ? { ok: false, problems } : { ok: true, template: r.data };
}

/** Cycle detection across a track's dependencies. */
export function findDependencyCycle(templates: Pick<StepTemplate, "key" | "dependencies">[]): string[] | null {
  const deps = new Map(templates.map((t) => [t.key, t.dependencies]));
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (k: string): string[] | null => {
    if (state.get(k) === 2) return null;
    if (state.get(k) === 1) return [...stack.slice(stack.indexOf(k)), k];
    state.set(k, 1); stack.push(k);
    for (const d of deps.get(k) ?? []) { const c = visit(d); if (c) return c; }
    stack.pop(); state.set(k, 2);
    return null;
  };
  for (const k of deps.keys()) { const c = visit(k); if (c) return c; }
  return null;
}

/**
 * Legacy step JSON import. Livewire handlers are dropped; the legacy `externalAccount` (portal login) block is NEVER imported
 * and any key that looks like a credential is stripped (A15: 0 credential fields).
 */
const CRED_KEY = /(pass(word)?|secret|token|login|username|credential|externalaccount|apikey)/i;
const LIVEWIRE_KEY = /^(jsId|wireClick|wireModel|wire:.*)$/;
export function stripLegacy(value: unknown): { value: unknown; dropped: string[] } {
  const dropped: string[] = [];
  const walk = (v: unknown, path: string): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`)).filter((x) => x !== undefined);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (CRED_KEY.test(k) || LIVEWIRE_KEY.test(k)) { dropped.push(`${path}.${k}`); continue; }
        if (k === "type" && typeof x === "string" && /externalaccount/i.test(x)) return undefined;
        out[k] = walk(x, `${path}.${k}`);
      }
      return out;
    }
    return v;
  };
  return { value: walk(value, "$"), dropped };
}

export interface LegacyStep { title?: string; description?: string; type?: string; videoUrl?: string; buttons?: { label?: string; url?: string }[]; instructions?: string[] }
export function legacyStepToTemplate(s: LegacyStep, ctx: { key: string; trackKey: string; id: string; order: number }): StepTemplate {
  const blocks: unknown[] = [];
  const paragraphs = [s.description].filter(Boolean) as string[];
  if (paragraphs.length || s.instructions?.length) blocks.push({ id: `${ctx.key}-text`, type: "richText", paragraphs, bullets: s.instructions ?? [] });
  if (s.videoUrl) blocks.push({ id: `${ctx.key}-video`, type: "video", url: s.videoUrl });
  const buttons = (s.buttons ?? []).filter((b) => b.label && b.url);
  if (buttons.length) blocks.push({ id: `${ctx.key}-buttons`, type: "buttons", buttons: buttons.map((b) => ({ label: b.label!, style: "secondary", action: { kind: "open_url", url: b.url! } })) });
  const t = StepTemplateSchema.safeParse({
    id: ctx.id, key: ctx.key, trackKey: ctx.trackKey, stepType: "information", title: s.title ?? ctx.key, blocks,
    scope: { level: "global", mode: "add" }, order: ctx.order, version: 1, status: "draft",
  });
  if (!t.success) throw new AppError("validation_failed", t.error.issues.map((i) => i.message).join("; "));
  return t.data;
}

/** AI output is always forced to a draft with no effective date: it can never publish itself. */
export function asDraftFromAi(t: StepTemplate, sources: StepTemplate["sources"]): StepTemplate {
  return { ...t, status: "draft", effectiveFrom: undefined, sources: sources.length ? sources : t.sources };
}
/** Steps with no source are flagged for the admin (the "improve and check" lane). */
export const stepsWithoutSource = (ts: StepTemplate[]) => ts.filter((t) => t.sources.length === 0).map((t) => t.key);
