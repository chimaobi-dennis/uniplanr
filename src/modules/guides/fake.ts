import type { Guide, Step, StepTemplate, Track } from "@/contracts";
import type { GuidesApi } from "./api";
import { fixtureTemplates, fixtureTracks } from "./fixtures";
import { createCatalogFake } from "../catalog";

/** Very small resolver: every published global template, due dates from the edition's application deadline. */
export function createGuidesFake(catalog = createCatalogFake()): GuidesApi {
  const extraTracks: Track[] = [];
  const guides = new Map<string, Guide>();
  const templates = new Map<string, StepTemplate>(fixtureTemplates.map((t) => [t.id, t]));
  const key = (a: { userId: string | null; anonymousId: string | null }) => a.userId ?? a.anonymousId ?? "";
  return {
    async createGuide(profile, editionIds, opts) {
      const ed = (await catalog.getEdition(editionIds[0]))?.edition;
      const due = ed?.deadlines.application;
      const steps: Step[] = [...templates.values()].filter((t) => t.status === "published").map((t, i) => ({
        id: `step_${i + 1}`, guideId: "guide_1", templateId: t.id, templateKey: t.key, templateVersion: t.version, trackKey: t.trackKey, stepType: t.stepType, title: t.title,
        blocks: t.blocks, context: { programEditionId: editionIds[0] }, status: i === 0 ? "current" : "pending", due, owner: t.owner, optional: t.optional, dependsOn: [], completion: t.completion, answers: {}, advisorNotes: [], order: t.order,
      }));
      const g: Guide = {
        id: "guide_1", userId: profile.userId, anonymousId: profile.anonymousId, profileVersion: profile.version,
        programs: editionIds.map((id, i) => ({ programEditionId: id, rank: i + 1, outcome: "pending", accepted: false })),
        scholarshipEditionIds: opts?.scholarshipEditionIds ?? [], tracks: fixtureTracks, steps, timeZone: "Europe/Stockholm", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      guides.set(key(profile), g);
      return g;
    },
    async getGuide(actor) { return guides.get(key(actor)) ?? null; },
    async completeStep(guideId, stepId, answers) {
      const g = [...guides.values()].find((x) => x.id === guideId);
      if (!g) throw new Error("guide not found");
      g.steps = g.steps.map((s) => (s.id === stepId ? { ...s, status: "completed", answers: { ...s.answers, ...answers }, completedAt: new Date().toISOString(), completedBy: "student" } : s));
      return g;
    },
    async replan(guideId) { const g = [...guides.values()].find((x) => x.id === guideId); if (!g) throw new Error("guide not found"); return g; },
    async recordOutcome(guideId, editionId, outcome) { const g = [...guides.values()].find((x) => x.id === guideId); if (!g) throw new Error("guide not found"); g.programs = g.programs.map((p) => (p.programEditionId === editionId ? { ...p, outcome } : p)); return g; },
    async acceptOffer(guideId, editionId) { const g = [...guides.values()].find((x) => x.id === guideId); if (!g) throw new Error("guide not found"); g.programs = g.programs.map((p) => ({ ...p, accepted: p.programEditionId === editionId })); return g; },
    async setRanking(guideId, order) { const g = [...guides.values()].find((x) => x.id === guideId); if (!g) throw new Error("guide not found"); g.programs = g.programs.map((p) => ({ ...p, rank: order.indexOf(p.programEditionId) + 1 })); return g; },
    async addProgramme(guideId, editionId) { const g = [...guides.values()].find((x) => x.id === guideId); if (!g) throw new Error("guide not found"); if (!g.programs.some((p) => p.programEditionId === editionId)) g.programs.push({ programEditionId: editionId, rank: g.programs.length + 1, outcome: "pending", accepted: false }); return g; },
    async markDocumentReady(userId, target, docType) {
      const g = [...guides.values()].find((x) => x.userId === userId);
      const done: string[] = [];
      for (const s of g?.steps ?? []) {
        const t = s.context.programEditionId === target.id || s.context.scholarshipEditionId === target.id;
        if (t && s.status !== "completed" && s.completion.kind === "document_uploaded" && s.completion.documentType === docType) { s.status = "completed"; s.completedAt = new Date().toISOString(); s.completedBy = "system"; done.push(s.id); }
      }
      return { completedStepIds: done };
    },
    async computeDeadlines(guideId) {
      const g = [...guides.values()].find((x) => x.id === guideId);
      return (g?.steps ?? []).filter((s) => s.due).map((s) => ({ stepId: s.id, due: s.due! }));
    },
    async listTracks() { return [...fixtureTracks, ...extraTracks]; },
    async saveTrack(t) {
      const all = [...fixtureTracks, ...extraTracks];
      const ex = all.find((x) => x.key === t.key);
      const saved = { ...t, status: ex ? ex.status : ("draft" as const) };
      const i = extraTracks.findIndex((x) => x.key === t.key);
      if (i >= 0) extraTracks[i] = saved; else if (!ex) extraTracks.push(saved);
      return saved;
    },
    async listTemplates(f) { return [...templates.values()].filter((t) => (!f?.trackKey || t.trackKey === f.trackKey) && (!f?.status || t.status === f.status)); },
    async resolveTemplates() { return [...templates.values()].filter((t) => t.status === "published"); },
    async previewTrack() { return []; },
    async saveDraft(t) { const d = { ...t, status: t.status === "in_review" ? t.status : ("draft" as const) }; templates.set(t.id, d); return d; },
    async impact(id) { const t = templates.get(id); return { templateId: id, fromVersion: t?.version ?? 0, toVersion: (t?.version ?? 0) + 1, affectedGuides: guides.size, stepsToAdd: 0, stepsToUpdate: guides.size, stepsUntouched: 0 }; },
    async publishVersion(id) { const t = templates.get(id); if (!t) throw new Error("not found"); const p = { ...t, version: t.version + 1, status: "published" as const }; templates.set(id, p); return p; },
  };
}
