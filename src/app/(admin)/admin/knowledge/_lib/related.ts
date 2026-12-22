import type { KnowledgeEntry, StepTemplate } from "@/contracts";

/**
 * Knowledge and steps are linked by what they are about, not by a stored foreign key: an entry that applies to a track
 * (and, when it names countries, a country) is related to the steps in that track at that country. Derived, so it never drifts.
 */
const sameTrack = (e: KnowledgeEntry, trackKey: string) => e.appliesTo.tracks.length === 0 || e.appliesTo.tracks.includes(trackKey);
const stepCountry = (t: StepTemplate) => (t.scope.level === "destination" ? t.scope.country : undefined);

export function relatedSteps(e: KnowledgeEntry, templates: StepTemplate[]): StepTemplate[] {
  if (e.appliesTo.tracks.length === 0 && e.appliesTo.countries.length === 0) return [];
  return templates.filter((t) => sameTrack(e, t.trackKey) && (e.appliesTo.countries.length === 0 || (stepCountry(t) ? e.appliesTo.countries.includes(stepCountry(t)!) : t.scope.level === "global")));
}

export function relatedKnowledge(t: StepTemplate, entries: KnowledgeEntry[]): KnowledgeEntry[] {
  const c = stepCountry(t);
  return entries.filter((e) => e.appliesTo.tracks.includes(t.trackKey) && (e.appliesTo.countries.length === 0 || (c ? e.appliesTo.countries.includes(c) : false)));
}

export const LEVELS = ["bachelor", "master", "doctoral"] as const;
export const levelsOf = (e: KnowledgeEntry) => e.appliesTo.audiences.filter((a) => a.startsWith("level:")).map((a) => a.slice(6));
export const otherAudiences = (e: KnowledgeEntry) => e.appliesTo.audiences.filter((a) => !a.startsWith("level:"));
