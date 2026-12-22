/**
 * Degree-field equivalence. status: UNVERIFIED editorial grouping (not an official equivalence).
 * `close` = same cluster; `related` = listed cluster pairs. Universities decide real relevance, so the
 * engine never returns `met` for a merely related field.
 */
export const FIELD_CLUSTERS: Record<string, string[]> = {
  computing: ["computer_science", "software_engineering", "information_systems", "data_science", "artificial_intelligence"],
  electrical: ["electrical_engineering", "electronics", "telecommunications"],
  mechanical: ["mechanical_engineering", "industrial_engineering"],
  built: ["civil_engineering", "architecture", "environmental_science"],
  quantitative: ["mathematics", "statistics", "physics"],
  chem_bio: ["chemistry", "chemical_engineering", "biotechnology", "biology"],
  health: ["medicine", "public_health"],
  business: ["economics", "business_administration", "finance", "accounting"],
  social: ["political_science", "international_relations", "sociology"],
  people: ["psychology", "education"],
  creative: ["design", "media_communication", "humanities"],
  law: ["law"],
};
const RELATED_CLUSTERS: [string, string][] = [
  ["computing", "quantitative"], ["computing", "electrical"], ["electrical", "quantitative"], ["electrical", "mechanical"],
  ["mechanical", "built"], ["mechanical", "quantitative"], ["built", "quantitative"], ["chem_bio", "health"],
  ["chem_bio", "quantitative"], ["business", "quantitative"], ["business", "social"], ["social", "people"],
  ["social", "law"], ["people", "health"], ["creative", "social"], ["computing", "business"],
];
export const FIELDS_SOURCE_NOTE = "Editorial grouping by Uniplanr; unverified; not an official equivalence table.";

const clusterOf = new Map<string, string>();
for (const [c, members] of Object.entries(FIELD_CLUSTERS)) for (const m of members) clusterOf.set(m, c);
const relatedSet = new Set(RELATED_CLUSTERS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));

export type FieldRelation = "same" | "close" | "related" | "none";
export function fieldRelation(a: string, b: string): FieldRelation {
  if (a === b) return "same";
  const ca = clusterOf.get(a), cb = clusterOf.get(b);
  if (!ca || !cb) return "none";
  if (ca === cb) return "close";
  return relatedSet.has(`${ca}|${cb}`) ? "related" : "none";
}
export const KNOWN_FIELD_KEYS: string[] = [...clusterOf.keys()];
const RANK: Record<FieldRelation, number> = { same: 3, close: 2, related: 1, none: 0 };
/** Best relation of `field` to any of `targets`. */
export function bestRelation(field: string, targets: readonly string[]): FieldRelation {
  let best: FieldRelation = "none";
  for (const t of targets) { const r = fieldRelation(field, t); if (RANK[r] > RANK[best]) best = r; }
  return best;
}
export const relationScore: Record<FieldRelation, number> = { same: 1, close: 0.7, related: 0.4, none: 0 };
