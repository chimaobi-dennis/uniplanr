import { evaluateNormalized, normalizeEdition, normalizeProfile } from "./eligibility";
import { explainMatch, createMemoryCache, type ExplanationCache, type Explanation } from "./explain";
import { matchEditions } from "./match";
import { matchScholarshipsPure, normalizeScholarship, toScholarshipResult } from "./scholarships";
import type {
  EligibilityVerdict, ExplainFn, MatchEdition, MatchFilters, MatchItem, MatchProfile, NormalizedEdition,
  NormalizedScholarship, ScholarshipEdition, ScholarshipResult,
} from "./types";

export interface EditionSource { list(): Promise<MatchEdition[]> }
export interface ScholarshipSource { list(): Promise<ScholarshipEdition[]> }
export type ScholarshipLevel = "teaser" | "full";

export interface MatchingService {
  evaluateEligibility(profile: MatchProfile, editionId: string): Promise<EligibilityVerdict>;
  matchPrograms(profile: MatchProfile, filters?: MatchFilters): Promise<MatchItem[]>;
  explainMatch(profile: MatchProfile, editionId: string): Promise<Explanation>;
  /** `level` comes from entitlements (WS-L); a teaser contains only the real count. */
  findScholarships(profile: MatchProfile, level: ScholarshipLevel, filters?: MatchFilters): Promise<ScholarshipResult>;
  scholarshipTeaser(profile: MatchProfile, filters?: MatchFilters): Promise<{ count: number }>;
}

export interface MatchingDeps {
  editions: EditionSource; scholarships: ScholarshipSource;
  explain?: ExplainFn; cache?: ExplanationCache; now?: () => Date;
}

export function createMatchingService(deps: MatchingDeps): MatchingService {
  const now = deps.now ?? (() => new Date());
  const cache = deps.cache ?? createMemoryCache();
  let editions: Promise<NormalizedEdition[]> | null = null;
  const load = () => (editions ??= deps.editions.list().then((l) => l.map(normalizeEdition)));
  const scholars = async (): Promise<NormalizedScholarship[]> => (await deps.scholarships.list()).map(normalizeScholarship);
  const byId = async (id: string) => {
    const e = (await load()).find((x) => x.id === id);
    if (!e) throw new Error(`matching: unknown edition ${id}`);
    return e;
  };
  const scholarshipItems = async (profile: MatchProfile, filters?: MatchFilters) => {
    const p = normalizeProfile(profile);
    const matched = matchEditions(p, await load(), { ...filters, includeNotEligible: false }, now());
    return matchScholarshipsPure(p, matched.map((m) => ({ editionId: m.edition.id, verdict: m.eligibility.verdict })), await scholars(), { now: now() });
  };
  return {
    async evaluateEligibility(profile, editionId) {
      return evaluateNormalized(normalizeProfile(profile), await byId(editionId), now().getTime());
    },
    async matchPrograms(profile, filters) { return matchEditions(profile, await load(), filters, now()); },
    async explainMatch(profile, editionId) {
      return explainMatch(profile, await byId(editionId), { explain: deps.explain, cache, now: now() });
    },
    async findScholarships(profile, level, filters) { return toScholarshipResult(await scholarshipItems(profile, filters), level); },
    async scholarshipTeaser(profile, filters) { return { count: (await scholarshipItems(profile, filters)).length }; },
  };
}
