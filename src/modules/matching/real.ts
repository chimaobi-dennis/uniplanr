import type {
  Entitlements, MatchFilters, MatchResult, ProgramEditionView, Scholarship, ScholarshipEdition as CScholarshipEdition,
  ScholarshipEligibilityResult, ScholarshipProgramLink, StudentProfile,
} from "@/contracts";
import { createCatalogFake, type CatalogApi } from "../catalog";
import type { MatchingApi } from "./api";
import { fitReasonOf, toContractCriterion, toContractResult, toEngineEdition, toEngineProfile, toEngineScholarship } from "./adapters";
import { describeCriterion } from "./describe";
import { evaluateNormalized, normalizeEdition, normalizeProfile } from "./eligibility";
import { explainMatch, createMemoryCache, type ExplanationCache } from "./explain";
import { matchEditions } from "./match";
import { matchScholarshipsPure, normalizeScholarship } from "./scholarships";
import type { ExplainFn } from "./types";

/** Where published scholarship editions and their programme links come from (catalog/scholarship module). */
export interface ScholarshipDataSource {
  listPublished(): Promise<{ scholarship: Pick<Scholarship, "name">; edition: CScholarshipEdition; links: ScholarshipProgramLink[] }[]>;
}
export interface MatchingDeps {
  catalog?: Pick<CatalogApi, "searchEditions" | "getEdition" | "listScholarshipEditions" | "listScholarshipLinks" | "listScholarships">;
  scholarships?: ScholarshipDataSource;
  /** Wraps `ai.run('match.explain')` + budget check in the composition layer; matching never imports a provider. */
  explain?: ExplainFn;
  cache?: ExplanationCache;
  now?: () => Date;
}

async function fromCatalog(c: NonNullable<MatchingDeps["catalog"]>) {
  const [links, editions, schemes] = await Promise.all([c.listScholarshipLinks(), c.listScholarshipEditions(), c.listScholarships()]);
  const names = new Map(schemes.map((s) => [s.id, s.name]));
  return editions.map((edition) => ({ scholarship: { name: names.get(edition.scholarshipId) ?? edition.scholarshipId }, edition, links }));
}

export function createMatchingReal(deps: MatchingDeps = {}): MatchingApi {
  const catalog = deps.catalog ?? createCatalogFake();
  const now = deps.now ?? (() => new Date());
  const cache = deps.cache ?? createMemoryCache();
  const published = (v: ProgramEditionView) => v.edition.reviewStatus === "published";
  const all = async (filters: Parameters<CatalogApi["searchEditions"]>[0]) => {
    const out: ProgramEditionView[] = [];
    let cursor: string | undefined;
    do {
      const page = await catalog.searchEditions(filters, { cursor, limit: 200 });
      out.push(...page.items.filter(published));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return out;
  };

  const matchPrograms: MatchingApi["matchPrograms"] = async (profile, filters = {}) => {
    const { includeClose = true, limit = 20, ...search } = filters as Partial<MatchFilters>;
    const views = await all(search);
    const items = matchEditions(toEngineProfile(profile), views.map(toEngineEdition), {}, now())
      .filter((m) => includeClose || m.tier === "eligible" || m.tier === "likely").slice(0, limit);
    return items.map((m, i): MatchResult => ({
      programEditionId: m.edition.id, eligibility: toContractResult(m.eligibility, profile.version), rank: i + 1,
      fitReasons: m.fitReasons.map(fitReasonOf), whatIsMissing: m.missing.map(describeCriterion), computedAt: m.eligibility.evaluatedAt,
    }));
  };

  return {
    async evaluateEligibility(profile, edition) {
      const v = evaluateNormalized(normalizeProfile(toEngineProfile(profile)), normalizeEdition(toEngineEdition(edition)), now().getTime());
      return toContractResult(v, profile.version);
    },
    matchPrograms,
    async explainMatch(profile, editionId) {
      const view = await catalog.getEdition(editionId);
      if (!view) throw new Error(`matching: unknown edition ${editionId}`);
      return (await explainMatch(toEngineProfile(profile), toEngineEdition(view), { explain: deps.explain, cache, now: now() })).text;
    },
    async matchScholarships(profile: StudentProfile, entitlements: Entitlements, editionId?: string) {
      const p = normalizeProfile(toEngineProfile(profile));
      const matched = (await matchPrograms(profile, { includeClose: false, limit: 100 })).filter((m) => !editionId || m.programEditionId === editionId);
      const rows = deps.scholarships ? await deps.scholarships.listPublished() : await fromCatalog(catalog);
      const sch = rows.map((r) => normalizeScholarship(toEngineScholarship(r.edition, r.scholarship.name, r.links)));
      const items = matchScholarshipsPure(p, matched.map((m) => ({ editionId: m.programEditionId, verdict: m.eligibility.verdict })), sch, { now: now() });
      const full: ScholarshipEligibilityResult[] = items.flatMap((i) => i.programEditionIds.map((pe) => ({
        scholarshipEditionId: i.scholarshipEditionId, programEditionId: pe, verdict: i.verdict, criteria: i.criteria.map(toContractCriterion),
      })));
      // Entitlement is applied here and only here; a teaser carries the honest count and no details.
      return { count: items.length, full: entitlements.features.scholarshipMatching ? full : null };
    },
  };
}
