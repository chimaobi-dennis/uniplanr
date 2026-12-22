import type { AdmissionPeriod, ProgramEditionView } from "@/contracts";

/** Max programmes the portal accepts per application round. Source of truth is the knowledge base; this is the fallback. */
export const DEFAULT_PORTAL_PROGRAMME_LIMIT = 4;

export type HandoffBlock = "edition_not_found" | "period_closed" | "period_not_open" | "link_broken";
export type HandoffDecision =
  | { ok: true; mode: "basket"; warnings: string[] }
  | { ok: true; mode: "search_fallback"; warnings: string[] }
  | { ok: false; block: HandoffBlock; message: string };

export interface PortalUrlsLike { addToBasket: string; findOnPortal: string }

/**
 * Decides what the interstitial does. Rules (ADMIN_PLAN §2.3):
 *  - the admission period must be open (otherwise tell the student when it opens/closed);
 *  - a broken link hides "Add" and falls back to portal search by code (never a dead link);
 *  - unchecked links still work but warn.
 */
export function decideHandoff(view: ProgramEditionView | null, period: AdmissionPeriod | undefined, urls: PortalUrlsLike | null, now: Date | string): HandoffDecision {
  if (!view || !urls) return { ok: false, block: "edition_not_found", message: "We couldn't find that programme." };
  const at = new Date(now).getTime();
  const status = period?.status ?? (view.edition.status === "open" ? "open" : view.edition.status === "expected" ? "upcoming" : "closed");
  const opensAt = period?.opensAt ? new Date(period.opensAt).getTime() : undefined;
  const closesAt = period?.closesAt ? new Date(period.closesAt).getTime() : undefined;
  if (status === "closed" || (closesAt !== undefined && at > closesAt)) {
    return { ok: false, block: "period_closed", message: `The ${period?.label ?? "admission"} round is closed. Look out for the next round.` };
  }
  if (status === "upcoming" || (opensAt !== undefined && at < opensAt)) {
    return { ok: false, block: "period_not_open", message: `The ${period?.label ?? "admission"} round is not open yet${period?.opensAt ? `: it opens ${period.opensAt.slice(0, 10)}` : ""}.` };
  }
  const health = view.edition.portal.linkHealth;
  if (health === "broken") return { ok: true, mode: "search_fallback", warnings: ["The direct add link is being fixed. Search the portal for the code below instead."] };
  return { ok: true, mode: "basket", warnings: health === "unchecked" ? ["We haven't checked this link recently. If it doesn't work, search by code."] : [] };
}

export type PortalState = "not_started" | "clicked" | "confirmed";
export interface PortalItem { programEditionId: string; code: string; name: string; state: PortalState }

/** Batch checklist: per-programme state from click log + confirmations. */
export function checklistItems(
  views: ProgramEditionView[],
  clicked: ReadonlySet<string>,
  confirmed: ReadonlySet<string>,
): PortalItem[] {
  return views.map((v) => ({
    programEditionId: v.edition.id,
    code: v.edition.portal.programCode,
    name: `${v.program.name}, ${v.university.name}`,
    state: confirmed.has(v.edition.id) ? "confirmed" : clicked.has(v.edition.id) ? "clicked" : "not_started",
  }));
}

export function checklistSummary(items: PortalItem[], limit: number) {
  const confirmed = items.filter((i) => i.state === "confirmed").length;
  return { confirmed, total: items.length, limit, overLimit: items.length > limit, remainingSlots: Math.max(0, limit - confirmed) };
}

/** Allow-list for the redirect target: only the portal origin (open-redirect guard). */
export function isPortalUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === "https:" && (u.hostname === "www.universityadmissions.se" || u.hostname === "universityadmissions.se"); } catch { return false; }
}

/** The click log stores identifiers only: never names, emails or portal data. */
export interface ClickLogEntry { userId: string; editionId: string; mode: "basket" | "search_fallback"; at: string; from?: string }
export function buildClickEntry(userId: string, editionId: string, mode: ClickLogEntry["mode"], at: string, from?: string): ClickLogEntry {
  return { userId, editionId, mode, at, ...(from === "plan" || from === "programme" ? { from } : {}) };
}
