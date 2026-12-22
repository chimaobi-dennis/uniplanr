import type { Program, ProgramEdition, ProgramEditionView, ProgramSearchFilters, University, Page, PageRequest } from "@/contracts";
import type { PortalTemplates } from "./admin-api";
import type { PortalUrls } from "./api";

export const DEFAULT_TEMPLATES: PortalTemplates = {
  addToBasket: "https://www.universityadmissions.se/intl/addtobasket?period={period_code}&id={program_code}",
  search: "https://www.universityadmissions.se/intl/search?freeText={program_code}&period={period_id}&sortBy=relevance",
  listingCrawl: "https://www.universityadmissions.se/intl/search?period={period_id}&sortBy=nameAsc&programmes=true&advancedLevel=true&searchableOnly=true&languageOfInstruction=en",
  version: 1,
};

/** Placeholders are `{period_code} {period_id} {program_code}`; the old camelCase spelling still renders. */
export function fillTemplate(tpl: string, e: ProgramEdition): string {
  const v: Record<string, string> = { period_code: e.portal.periodCode, period_id: e.portal.periodId, program_code: e.portal.programCode };
  return tpl.replace(/\{(period_code|periodCode|period_id|periodId|program_code|programCode)\}/g, (_m, k: string) => v[k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())] ?? "");
}
export function portalUrls(tpl: PortalTemplates, e: ProgramEdition): PortalUrls {
  return { addToBasket: fillTemplate(tpl.addToBasket, e), findOnPortal: fillTemplate(tpl.search, e) };
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "item";
}

export function matchesFilters(v: ProgramEditionView, f: ProgramSearchFilters): boolean {
  const t = f.text?.toLowerCase();
  if (t && !(v.program.name.toLowerCase().includes(t) || v.university.name.toLowerCase().includes(t))) return false;
  if (f.fields && !f.fields.includes(v.program.field)) return false;
  if (f.universityIds && !f.universityIds.includes(v.university.id)) return false;
  if (f.status && !f.status.includes(v.edition.status)) return false;
  if (f.level && v.program.level !== f.level) return false;
  if (f.language && v.program.language !== f.language) return false;
  if (f.intakeTerm && v.edition.intakeTerm !== f.intakeTerm) return false;
  if (f.academicYear && v.edition.academicYear !== f.academicYear) return false;
  if (f.city && v.university.city?.toLowerCase() !== f.city.toLowerCase()) return false;
  if (f.durationMaxMonths && (v.program.durationMonths ?? Infinity) > f.durationMaxMonths) return false;
  if (f.tuitionMaxMinor !== undefined && f.currency) {
    const t2 = v.edition.tuition.tuitionTotal;
    if (t2 && (t2.currency !== f.currency || t2.amountMinor > f.tuitionMaxMinor)) return false;
  }
  if (f.deadlineWithinDays) {
    const at = v.edition.deadlines.application?.at;
    if (!at) return false;
    const days = (Date.parse(at) - Date.now()) / 86_400_000;
    if (days < 0 || days > f.deadlineWithinDays) return false;
  }
  return true;
}

/** Cursor = offset; stable order by university then programme name. */
export function paginate<T>(items: T[], page?: Partial<PageRequest>): Page<T> {
  const limit = page?.limit ?? 50;
  const start = page?.cursor ? Number(page.cursor) || 0 : 0;
  const slice = items.slice(start, start + limit);
  return { items: slice, nextCursor: start + limit < items.length ? String(start + limit) : null };
}

export const sortViews = (a: ProgramEditionView, b: ProgramEditionView) =>
  a.university.name.localeCompare(b.university.name) || a.program.name.localeCompare(b.program.name) || b.edition.academicYear - a.edition.academicYear;

export type { Program, University };
