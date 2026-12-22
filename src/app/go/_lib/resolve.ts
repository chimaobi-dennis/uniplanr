import { apis } from "@/app/(student)/_lib/apis";
import { decideHandoff, type HandoffDecision } from "./handoff";

/** Loads edition, period and generated portal URLs, then decides. URLs come from catalog templates; nothing personal is added. */
export async function resolveHandoff(editionId: string, now: Date | string = new Date()) {
  const cat = (await apis()).catalog;
  const [view, urls, periods] = await Promise.all([cat.getEdition(editionId), cat.buildPortalUrls(editionId), cat.listAdmissionPeriods()]);
  const period = view ? periods.find((p) => p.id === view.edition.admissionPeriodId) : undefined;
  const decision: HandoffDecision = decideHandoff(view, period, urls, now);
  return { view, urls, period, decision };
}
