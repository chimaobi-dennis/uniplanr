import type { PortalRef, PortalUrlTemplates } from "./urls";
import { addToBasketUrl, searchByCodeUrl } from "./urls";

export type LinkHealth = "ok" | "code_missing" | "period_closed" | "http_error" | "unreachable";

export interface LinkChecker {
  /** Does the programme code still appear in the portal search for this period? */
  codeListed(ref: Required<Pick<PortalRef, "periodCode" | "periodId" | "programCode">>): Promise<boolean | "error">;
  /** Plain HTTP reachability of any URL (university pages, add-to-basket). */
  head(url: string): Promise<{ status: number } | "error">;
}

export interface LinkHealthResult {
  editionId: string;
  health: LinkHealth;
  addUrl: string;
  fallbackUrl: string;
  showAddButton: boolean;
}

export async function checkEditionLink(
  editionId: string,
  ref: Required<Pick<PortalRef, "periodCode" | "periodId" | "programCode">>,
  periodOpen: boolean,
  checker: LinkChecker,
  templates?: PortalUrlTemplates,
): Promise<LinkHealthResult> {
  const addUrl = addToBasketUrl(ref, templates);
  const fallbackUrl = searchByCodeUrl(ref, templates);
  let health: LinkHealth;
  if (!periodOpen) health = "period_closed";
  else {
    const listed = await checker.codeListed(ref);
    health = listed === "error" ? "unreachable" : listed ? "ok" : "code_missing";
  }
  return { editionId, health, addUrl, fallbackUrl, showAddButton: health === "ok" };
}

/** Fake for tests: a set of listed codes. */
export function fakeLinkChecker(listed: string[], failing: string[] = []): LinkChecker {
  return {
    async codeListed(ref) {
      if (failing.includes(ref.programCode)) return "error";
      return listed.includes(ref.programCode);
    },
    async head(url) {
      return failing.some((f) => url.includes(f)) ? "error" : { status: 200 };
    },
  };
}
