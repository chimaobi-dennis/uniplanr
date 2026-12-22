import { getContainer } from "@/server/container";
import { inngest } from "./client";
import { checkLinkHealth, expireScholarships, purgeDeletedDocuments, rollupBudgets, runIngestionRefresh, runRollForward, scanDeadlineReminders } from "./jobs";
import { buildJobPorts } from "./ports-from-container";
import { createMemoryRunLog, type JobPorts } from "./ports";

// One run log per process; Inngest's own step memoisation + concurrency=1 cover multi-instance overlap,
// and the downstream modules (notifications, ingestion) are idempotent by key.
const runs = createMemoryRunLog();
let ports: Promise<JobPorts> | undefined;
const getPorts = () => (ports ??= getContainer().then((c) => buildJobPorts(c, { runs })).catch((e) => { ports = undefined; throw e; }));

const mk = <T extends object>(id: string, trigger: { cron: string } | { event: string }, run: (p: JobPorts) => Promise<T>) =>
  inngest.createFunction(
    { id, triggers: [trigger, { event: `uniplanr/jobs.${id}` }], concurrency: { limit: 1 }, retries: 3 },
    async ({ step }) => step.run("run", async () => run(await getPorts())),
  );

/** Reminder scan: every 15 minutes (deadline-change latency target) — notifications skips what is not yet due. */
export const deadlineScan = mk("deadline-scan", { cron: "*/15 * * * *" }, scanDeadlineReminders);
export const rollForward = mk("roll-forward", { cron: "0 5 * * *" }, runRollForward);
export const ingestionRefresh = mk("ingestion-refresh", { cron: "0 3 * * 1" }, runIngestionRefresh);
export const documentPurge = mk("document-purge", { cron: "30 2 * * *" }, purgeDeletedDocuments);
export const linkHealth = mk("link-health", { cron: "0 */6 * * *" }, checkLinkHealth);
export const budgetRollup = mk("budget-rollup", { cron: "15 0 * * *" }, rollupBudgets);
export const scholarshipExpiry = mk("scholarship-expiry", { cron: "45 1 * * *" }, expireScholarships);

export const functions = [deadlineScan, rollForward, ingestionRefresh, documentPurge, linkHealth, budgetRollup, scholarshipExpiry];
