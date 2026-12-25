import type { Container } from "@/server/container";
import { getBillingRuntime } from "@/modules/billing";
import { DEFAULT_JOB_CONFIG, createMemoryRunLog, jobConfigFromEnv, type JobPorts, type LinkHealth, type PortalLink, type RunLog } from "./ports";

type Loose = Record<string, unknown>;
const fn = <T extends (...a: never[]) => unknown>(o: unknown, name: string): T | undefined => {
  const f = (o as Loose)[name];
  return typeof f === "function" ? ((f as T).bind(o) as T) : undefined;
};

/** HEAD (then GET) with a timeout. 429/503 mean "busy", not "gone": reported as ok so a maintenance window does not flag every link. */
export async function httpLinkCheck(url: string, fetchImpl: typeof fetch = fetch): Promise<LinkHealth> {
  const attempt = async (method: "HEAD" | "GET") => fetchImpl(url, { method, redirect: "follow", signal: AbortSignal.timeout(8000) });
  try {
    let res = await attempt("HEAD");
    if (res.status === 405 || res.status === 501) res = await attempt("GET");
    return res.ok || res.status === 429 || res.status === 503 ? "ok" : "broken";
  } catch { return "broken"; }
}

export interface BuildJobPortsOptions { runs?: RunLog; env?: Record<string, string | undefined>; linkChecker?: JobPorts["linkChecker"]; log?: JobPorts["log"] }

/** Fills JobPorts from module public APIs; capabilities a module does not expose yet stay undefined (job reports `skipped`). */
export function buildJobPorts(c: Container, o: BuildJobPortsOptions = {}): JobPorts {
  const { apis } = c;
  const env = o.env ?? process.env;
  const guidesFeed = fn<(from: Date, to: Date) => Promise<JobPorts["deadlines"] extends { listBetween(...a: never[]): infer R } ? Awaited<R> : never>>(apis.guides, "listDeadlinesBetween");
  const recordFromUpsert: JobPorts["catalog"]["recordLinkHealth"] = async (editionId, health, at) => {
    const view = await apis.catalog.getEdition(editionId);
    if (!view || view.edition.portal.linkHealth === health) return; // only changes are written (and published as edition.changed)
    await apis.catalog.upsertEdition({ ...view.edition, portal: { ...view.edition.portal, linkHealth: health, linkCheckedAt: at.toISOString() } }, "system:jobs");
  };
  return {
    now: c.deps.now,
    runs: o.runs ?? createMemoryRunLog(),
    events: c.events,
    log: o.log ?? ((level, msg, data) => console[level === "info" ? "log" : level](`[jobs] ${msg}`, data ?? "")),
    notifications: { scheduleForDeadline: (u, r, d) => apis.notifications.scheduleForDeadline(u, r, d), tick: fn(apis.notifications, "tick") },
    deadlines: guidesFeed ? { listBetween: guidesFeed } : undefined,
    ingestion: { startIngestion: (s, actor) => apis.ingestion.startIngestion(s, actor) },
    catalog: {
      listAdmissionPeriods: () => apis.catalog.listAdmissionPeriods(),
      async listPortalLinks() {
        const out: PortalLink[] = [];
        let cursor: string | undefined;
        do {
          const page = await apis.catalog.searchEditions({ status: ["open", "expected"] }, { limit: 200, cursor });
          for (const v of page.items) {
            const urls = await apis.catalog.buildPortalUrls(v.edition.id);
            if (urls) out.push({ editionId: v.edition.id, url: urls.findOnPortal });
          }
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return out;
      },
      recordLinkHealth: recordFromUpsert,
      async listScholarshipEditions() {
        return (await apis.catalog.listScholarshipEditions()).map((e) => ({ id: e.id, cycle: e.cycle, reviewStatus: e.reviewStatus }));
      },
      expireScholarshipEdition: fn(apis.catalog, "archiveScholarshipEdition"),
    },
    linkChecker: o.linkChecker ?? { check: (u) => httpLinkCheck(u) },
    documents: { purgeDeleted: fn(apis.documents, "purgeDeleted") },
    billing: {
      dailyUsage: fn(apis.billing, "dailyUsage"), saveRollup: fn(apis.billing, "saveRollup"),
      // The runtime exists only once real billing is wired; without it the job reports `skipped`.
      reconcilePayments: async (from, to) => getBillingRuntime().orders.reconcile(from, to),
    },
    config: { ...DEFAULT_JOB_CONFIG, ...jobConfigFromEnv(env) },
  };
}
