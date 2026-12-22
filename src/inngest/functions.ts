import { getContainer } from "@/server/container";
import { inngest } from "./client";
import { checkLinkHealth, expireScholarships, purgeDeletedDocuments, rollupBudgets, runIngestionRefresh, runRollForward, scanDeadlineReminders } from "./jobs";
import { buildJobPorts } from "./ports-from-container";
import { createMemoryRunLog, type JobPorts, type RunLog } from "./ports";
import { createJobRecorder, createSqlRunLog } from "./run-log";

// With a database, claims and run history are stored there (so a restart or a second instance does not re-run a slot, and the admin
// jobs monitor has something to show). Without one the claim log is per process, as before.
type Record = <T extends object>(name: string, run: () => Promise<T>) => Promise<T>;
let ctx: Promise<{ ports: JobPorts; record: Record }> | undefined;
const getCtx = () => (ctx ??= getContainer().then(async (c) => {
  const client = c.db.mode === "prisma" ? ((await c.db.client()) as unknown as Parameters<typeof createSqlRunLog>[0]) : null;
  const runs: RunLog = client ? createSqlRunLog(client) : createMemoryRunLog();
  const record: Record = client ? createJobRecorder(client, c.deps.now) : (_n, run) => run();
  return { ports: buildJobPorts(c, { runs }), record };
}).catch((e) => { ctx = undefined; throw e; }));

const mk = <T extends object>(id: string, trigger: { cron: string } | { event: string }, run: (p: JobPorts) => Promise<T>) =>
  inngest.createFunction(
    { id, triggers: [trigger, { event: `uniplanr/jobs.${id}` }], concurrency: { limit: 1 }, retries: 3 },
    async ({ step }) => step.run("run", async () => { const { ports, record } = await getCtx(); return record(id, () => run(ports)); }),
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
