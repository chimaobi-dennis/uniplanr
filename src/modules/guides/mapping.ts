import type { Guide as ContractGuide, Step as ContractStep, Track } from "../../contracts/guide";
import { isPast } from "./dates";
import type { Guide, GuideStep } from "./guide";
import { uuidFor, asUuid } from "./ids";

const stepId = (guideId: string, instanceKey: string) => uuidFor("gstep", asUuid("guide", guideId), instanceKey);

export function toContractStep(g: Pick<Guide, "id">, s: GuideStep, all: GuideStep[], index: number, nowIso: string): ContractStep {
  const depsDone = s.dependsOn.every((d) => all.find((x) => x.instanceKey === d)?.status !== "open");
  const status: ContractStep["status"] =
    s.status === "done" ? "completed" : s.status === "open" ? (s.due && isPast(s.due, nowIso) ? "overdue" : depsDone ? "current" : "pending") : "skipped";
  return {
    id: stepId(g.id, s.instanceKey), guideId: asUuid("guide", g.id), templateId: s.templateId, templateKey: s.stepKey, templateVersion: s.templateVersion, trackKey: s.trackKey,
    phaseKey: s.template.phaseKey, stepType: s.template.stepType, title: s.template.title, blocks: s.template.blocks,
    context: { ...(s.editionId ? { programEditionId: s.editionId } : {}), ...(s.scholarshipId ? { scholarshipEditionId: s.scholarshipId } : {}) },
    status, due: s.due ?? undefined, owner: s.owner, optional: s.template.optional, dependsOn: s.dependsOn.map((d) => stepId(g.id, d)),
    completion: s.template.completion, answers: s.answers, advisorNotes: [], completedAt: s.completedAt, order: index,
  };
}

export function toContractGuide(g: Guide, tracks: Track[], nowIso: string): ContractGuide {
  const live = g.steps.filter((s) => s.status !== "withdrawn");
  const trackOrder = new Map(tracks.map((t) => [t.key, t.order]));
  const sorted = [...live].sort((a, b) => (trackOrder.get(a.trackKey) ?? 0) - (trackOrder.get(b.trackKey) ?? 0) || a.template.order - b.template.order);
  const visibleTracks = tracks.filter((t) => !g.gatedTracks.includes(t.key) || true);
  return {
    id: asUuid("guide", g.id), userId: g.userId, anonymousId: null, profileVersion: 1,
    programs: g.programmes.map((p) => ({ programEditionId: p.editionId, rank: p.rank, outcome: p.outcome, accepted: p.accepted })),
    scholarshipEditionIds: g.scholarshipIds, selectionLockedAt: g.selectionLockedAt, tracks: visibleTracks,
    steps: sorted.map((s, i) => toContractStep(g, s, g.steps, i, nowIso)), timeZone: g.timeZone ?? "Europe/Stockholm", createdAt: g.createdAt, updatedAt: g.updatedAt,
  };
}

/** Find the engine instance key for a contract step id. */
export function instanceKeyFor(g: Guide, contractStepId: string): string | undefined {
  return g.steps.find((s) => stepId(g.id, s.instanceKey) === contractStepId)?.instanceKey;
}
