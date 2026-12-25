import { getContainer } from "@/server/container";
import { inngest } from "./client";
import { checkLinkHealth, expireScholarships, purgeDeletedDocuments, reconcilePayments, rollupBudgets, runIngestionRefresh, runRollForward, runRetention, scanDeadlineReminders } from "./jobs";
import { buildJobPorts } from "./ports-from-container";
import { createMemoryRunLog, type JobPorts, type RunLog } from "./ports";
import { createRetentionPort } from "./retention-sql";
import { createJobRecorder, createSqlRunLog } from "./run-log";

// With a database, claims and run history are stored there (so a restart or a second instance does not re-run a slot, and the admin
// jobs monitor has something to show). Without one the claim log is per process, as before.
type Record = <T extends object>(name: string, run: () => Promise<T>) => Promise<T>;
let ctx: Promise<{ ports: JobPorts; record: Record }> | undefined;
const getCtx = () => (ctx ??= getContainer().then(async (c) => {
  const client = c.db.mode === "prisma" ? ((await c.db.client()) as unknown as Parameters<typeof createSqlRunLog>[0]) : null;
  const runs: RunLog = client ? createSqlRunLog(client) : createMemoryRunLog();
  const record: Record = client ? createJobRecorder(client, c.deps.now) : (_n, run) => run();
  const ports = buildJobPorts(c, { runs });
  if (client) ports.retention = createRetentionPort(client);
  return { ports, record };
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

/** GDPR retention: anonymous sessions 30 days, chat 12 months, audit log 24 months. */
export const dataRetention = mk("data-retention", { cron: "20 3 * * *" }, runRetention);

/** Hourly: applies payments whose webhook was missed or failed midway. */
export const paymentReconcile = mk("payment-reconcile", { cron: "10 * * * *" }, reconcilePayments);

export const functions = [deadlineScan, rollForward, ingestionRefresh, documentPurge, linkHealth, budgetRollup, scholarshipExpiry, dataRetention, paymentReconcile];
