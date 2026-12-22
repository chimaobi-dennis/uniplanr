import { ProgramRequirementsSchema, type ProgramRequirements, type Provenance } from "@/contracts";

type Get = (k: string) => string | undefined;
const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
const list = (v: string | undefined) => (v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const bool = (v: string | undefined) => v === "on" || v === "true";

/** Source URL + quote + verified date entered next to a field become its provenance. Empty = unverified. */
function prov(get: Get, p: string): Provenance | undefined {
  const url = get(`${p}.sourceUrl`), quote = get(`${p}.quote`), verifiedAt = get(`${p}.verifiedAt`);
  if (!url && !verifiedAt) return undefined;
  return { source: url ? { url, quote } : undefined, verification: verifiedAt ? "verified" : "needs_verification", verifiedAt: verifiedAt ? new Date(verifiedAt).toISOString() : undefined };
}

export const ROWS = 3;

/** FormData (flattened to strings) -> typed requirements. Blank rows are skipped. Throws ZodError on invalid data. */
export function parseRequirementsForm(get: Get): ProgramRequirements {
  const out: Record<string, unknown> = { languages: [], prerequisites: [], documents: [] };
  if (get("degree.minLevel")) out.degree = { minLevel: get("degree.minLevel"), acceptedFields: list(get("degree.acceptedFields")), text: get("degree.text"), mandatory: bool(get("degree.mandatory")), provenance: prov(get, "degree") };
  if (get("grade.scale") && get("grade.value")) out.grade = { minimum: { scale: get("grade.scale"), value: num(get("grade.value")) }, mandatory: bool(get("grade.mandatory")), provenance: prov(get, "grade") };
  for (let i = 0; i < 10; i++) {
    const p = `lang.${i}`;
    if (get(`${p}.test`)) (out.languages as unknown[]).push({ test: get(`${p}.test`), minOverall: num(get(`${p}.minOverall`)), minSubscore: num(get(`${p}.minSubscore`)), exemptions: list(get(`${p}.exemptions`)), mandatory: bool(get(`${p}.mandatory`)), provenance: prov(get, p) });
    const q = `pre.${i}`;
    if (get(`${q}.subject`)) (out.prerequisites as unknown[]).push({ subject: get(`${q}.subject`), minCredits: num(get(`${q}.minCredits`)) ?? 0, mandatory: bool(get(`${q}.mandatory`)), provenance: prov(get, q) });
    const d = `doc.${i}`;
    if (get(`${d}.type`)) (out.documents as unknown[]).push({ type: get(`${d}.type`), required: bool(get(`${d}.required`)), wordLimit: num(get(`${d}.wordLimit`)), pageLimit: num(get(`${d}.pageLimit`)), templateUrl: get(`${d}.templateUrl`), aiAssistance: get(`${d}.ai`) ?? "unspecified", provenance: prov(get, d) });
  }
  const yrs = num(get("workExperienceYearsMin"));
  if (yrs !== undefined) out.workExperienceYearsMin = yrs;
  out.selectionCriteria = list(get("selectionCriteria"));
  out.otherNotes = list(get("otherNotes"));
  return ProgramRequirementsSchema.parse(out);
}
