<<<<<<< HEAD
import type { TemplateImpact } from "@/contracts";
=======
import type { TemplateImpact } from "@/contracts/guide";
>>>>>>> claude/guides-knowledge-839b5f
import { reresolve, type Guide, type GuideEnv } from "./guide";
import { StepTemplateSchema, type StepTemplate } from "./types";

export interface TemplateRepository {
  getLive(id: string): Promise<StepTemplate | null>;
  getDraft(id: string): Promise<StepTemplate | null>;
  saveDraft(t: StepTemplate): Promise<void>;
  publish(t: StepTemplate): Promise<void>;
  versions(id: string): Promise<StepTemplate[]>;
  listLive(): Promise<StepTemplate[]>;
}

export class InMemoryTemplateRepository implements TemplateRepository {
  private drafts = new Map<string, StepTemplate>();
  private live = new Map<string, StepTemplate>();
  private history = new Map<string, StepTemplate[]>();
  async getLive(id: string) { return this.live.get(id) ?? null; }
  async getDraft(id: string) { return this.drafts.get(id) ?? this.live.get(id) ?? null; }
  async saveDraft(t: StepTemplate) { this.drafts.set(t.id, StepTemplateSchema.parse(t)); }
  async publish(t: StepTemplate) { this.live.set(t.id, t); this.drafts.delete(t.id); this.history.set(t.id, [...(this.history.get(t.id) ?? []), structuredClone(t)]); }
  async versions(id: string) { return this.history.get(id) ?? []; }
  async listLive() { return [...this.live.values()]; }
}

/** Immutable version snapshot: the live version number goes up by one each publish. */
export async function publishVersion(repo: TemplateRepository, templateId: string, now: string): Promise<StepTemplate> {
  const draft = await repo.getDraft(templateId);
  if (!draft) throw new Error(`Unknown template ${templateId}`);
  const live = await repo.getLive(templateId);
  const published: StepTemplate = { ...draft, version: (live?.version ?? 0) + 1, status: "published", effectiveFrom: draft.effectiveFrom ?? now };
  await repo.publish(published);
  return published;
}

/** Contract-shaped impact of publishing the current draft over the live version ("add to existing plans"). */
export async function templateImpact(repo: TemplateRepository, templateId: string, guides: Guide[], env: GuideEnv): Promise<TemplateImpact> {
  const draft = await repo.getDraft(templateId);
  if (!draft) throw new Error(`Unknown template ${templateId}`);
  const live = await repo.getLive(templateId);
  const candidate: StepTemplate = { ...draft, version: (live?.version ?? 0) + 1, status: "published" };
  const templates = env.templates.filter((t) => t.id !== templateId).concat(candidate);
  let add = 0, update = 0, untouched = 0, affected = 0;
  for (const g of guides) {
    const { report } = reresolve(g, env, templates);
    const mine = (k: string) => g.steps.find((s) => s.instanceKey === k)?.templateId === templateId || k.startsWith(candidate.key);
    const a = report.added.filter(mine).length, u = report.updated.filter(mine).length;
    add += a; update += u;
    untouched += g.steps.filter((s) => s.templateId === templateId && (s.status === "done" || s.status === "skipped")).length;
    if (a + u > 0) affected++;
  }
  return { templateId, fromVersion: live?.version ?? 0, toVersion: candidate.version, affectedGuides: affected, stepsToAdd: add, stepsToUpdate: update, stepsUntouched: untouched };
}
