import { z } from "zod";

/** Versioned URL templates (config; a portal URL change is a one-line edit). */
export const PortalUrlTemplates = z.object({
  version: z.number().int(),
  baseUrl: z.string().url(),
  addToBasket: z.string(),
  searchByCode: z.string(),
  listingCrawl: z.string(),
});
export type PortalUrlTemplates = z.infer<typeof PortalUrlTemplates>;

export const DEFAULT_PORTAL_TEMPLATES: PortalUrlTemplates = {
  version: 1,
  baseUrl: "https://www.universityadmissions.se",
  addToBasket: "{base}/intl/addtobasket?period={periodCode}&id={programCode}",
  searchByCode: "{base}/intl/search?freeText={programCode}&period={periodId}&sortBy=relevance",
  listingCrawl:
    "{base}/intl/search?period={periodId}&sortBy=nameAsc&programmes=true&advancedLevel=true&searchableOnly=true&languageOfInstruction=en&page={page}",
};

export interface PortalRef {
  periodCode: string; // portal period code, e.g. HT_2027
  periodId: string; // numeric period id, e.g. "30"
  programCode?: string;
  page?: number;
}

function fill(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined) throw new Error(`Missing template variable: ${k}`);
    return v;
  });
}

function vars(t: PortalUrlTemplates, r: PortalRef): Record<string, string> {
  const v: Record<string, string> = {
    base: t.baseUrl.replace(/\/$/, ""),
    periodCode: encodeURIComponent(r.periodCode),
    periodId: encodeURIComponent(r.periodId),
    page: String(r.page ?? 1),
  };
  if (r.programCode !== undefined) v.programCode = encodeURIComponent(r.programCode);
  return v;
}

export function addToBasketUrl(r: PortalRef, t: PortalUrlTemplates = DEFAULT_PORTAL_TEMPLATES): string {
  return fill(t.addToBasket, vars(t, r));
}
export function searchByCodeUrl(r: PortalRef, t: PortalUrlTemplates = DEFAULT_PORTAL_TEMPLATES): string {
  return fill(t.searchByCode, vars(t, r));
}
export function listingCrawlUrl(r: Omit<PortalRef, "programCode">, t: PortalUrlTemplates = DEFAULT_PORTAL_TEMPLATES): string {
  return fill(t.listingCrawl, vars(t, r));
}
