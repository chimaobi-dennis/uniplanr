import { runClaimed, type JobPorts, type LinkHealth, type RollupRow } from "./ports";

export type JobResult<T extends object = Record<string, never>> = ({ skipped: string } | ({ skipped?: undefined } & T));
const DAY = 86_400_000;
const SYSTEM_ACTOR = "system:jobs";
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const isoWeek = (d: Date) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${String(Math.ceil(((+t - +y) / DAY + 1) / 7)).padStart(2, "0")}`; };

/**
 * 1. Deadline reminder scan. (Re)schedules reminders for every deadline in the horizon, then lets notifications send what is due.
 * Idempotent: notifications dedupes by (user, rule, period) and a changed deadline replaces pending reminders; the run key stops double ticks.
 */
export async function scanDeadlineReminders(p: JobPorts, slot?: string): Promise<JobResult<{ scheduled: number; failed: number; ticked: boolean }>> {
  const now = p.now();
  if (!p.deadlines) return { skipped: "guides exposes no deadline feed (listBetween)" };
  const deadlines = p.deadlines;
  // The slot counts as done only when the scan and the send both finished: a crash before that leaves it open for the retry.
  const run = await runClaimed(p.runs, `deadline-scan:${slot ?? now.toISOString().slice(0, 16)}`, async () => {
    const due = await deadlines.listBetween(now, new Date(+now + p.config.reminderHorizonDays * DAY));
    let scheduled = 0, failed = 0;
    for (const d of due) {
      try { await p.notifications.scheduleForDeadline(d.userId, d.ref, d.deadline); scheduled++; }
      catch (e) { failed++; p.log("warn", "deadline schedule failed", { ref: d.ref, err: e instanceof Error ? e.name : "error" }); }
    }
    let ticked = false;
    if (p.notifications.tick) { await p.notifications.tick(now); ticked = true; }
    return { scheduled, failed, ticked };
  });
  return run.ran ? run.result : { skipped: "already ran for this slot" };
}

interface Spend { used: number; cap: number }
async function startCapped(p: JobPorts, spend: Spend, source: Parameters<JobPorts["ingestion"]["startIngestion"]>[0]) {
  const remaining = spend.cap - spend.used;
  if (remaining <= 0) return null;
  const cap = Math.min(p.config.perRunCostCapMicroUsd, remaining);
  const job = await p.ingestion.startIngestion({ ...source, costCapMicroUsd: cap }, SYSTEM_ACTOR);
  // Count the estimate when known, else the full per-run cap (worst case), so one invocation can never exceed its ceiling.
  spend.used += Math.min(cap, job.estimatedCostMicroUsd ?? cap);
  return job;
}

/**
 * One period under a claim. The claim is kept only when an ingestion run really started: a run refused by the spending cap, or a
 * start that threw, gives the period back so a later invocation picks it up.
 */
async function startPeriodRuns(p: JobPorts, periods: { id: string }[], keyOf: (periodId: string) => string) {
  const spend: Spend = { used: 0, cap: p.config.perInvocationCostCapMicroUsd };
  const started: string[] = [], skippedPeriods: string[] = [];
  let capped = false;
  for (const per of periods) {
    const run = await runClaimed(p.runs, keyOf(per.id), () => startCapped(p, spend, { kind: "portal_listing", admissionPeriodId: per.id }), (job) => job !== null);
    if (!run.ran) { skippedPeriods.push(per.id); continue; }
    if (!run.result) { capped = true; break; }
    started.push(run.result.id);
  }
  return { started, skippedPeriods, capped, spentMicroUsd: spend.used };
}

/**
 * 2a. Roll-forward: when an admission period opens, clone last round into drafts via a portal listing run (reviewed by humans, never auto-published).
 * Each period rolls forward once ever (claim key), capped per run and per invocation.
 */
export async function runRollForward(p: JobPorts): Promise<JobResult<{ started: string[]; skippedPeriods: string[]; capped: boolean; spentMicroUsd: number }>> {
  const now = p.now();
  const periods = (await p.catalog.listAdmissionPeriods()).filter((x) => x.status === "open" || (x.status === "upcoming" && x.opensAt && Date.parse(x.opensAt) <= +now));
  return startPeriodRuns(p, periods, (id) => `rollforward:${id}`);
}

/** 2b. Weekly ingestion refresh of every open period (keeps fees, deadlines and links current). One run per period per ISO week. */
export async function runIngestionRefresh(p: JobPorts): Promise<JobResult<{ started: string[]; skippedPeriods: string[]; capped: boolean; spentMicroUsd: number }>> {
  const now = p.now();
  const open = (await p.catalog.listAdmissionPeriods()).filter((x) => x.status === "open");
  return startPeriodRuns(p, open, (id) => `refresh:${id}:${isoWeek(now)}`);
}

/** 3. Hard-delete soft-deleted documents older than the retention window. */
export async function purgeDeletedDocuments(p: JobPorts): Promise<JobResult<{ purged: number; cutoff: string }>> {
  if (!p.documents.purgeDeleted) return { skipped: "documents exposes no purgeDeleted" };
  const cutoff = new Date(+p.now() - p.config.documentRetentionDays * DAY);
  const purge = p.documents.purgeDeleted;
  const run = await runClaimed(p.runs, `doc-purge:${isoDay(p.now())}`, () => purge(cutoff));
  return run.ran ? { purged: run.result, cutoff: cutoff.toISOString() } : { skipped: "already ran today" };
}

/** 4. Portal link health: HEAD-check generated URLs in bounded batches; record only changes; announce broken ones via the event bus. */
export async function checkLinkHealth(p: JobPorts): Promise<JobResult<{ checked: number; broken: string[]; recorded: number }>> {
  const now = p.now();
  const run = await runClaimed(p.runs, `link-health:${now.toISOString().slice(0, 13)}`, () => checkLinks(p, now));
  return run.ran ? run.result : { skipped: "already ran this hour" };
}
async function checkLinks(p: JobPorts, now: Date) {
  const links = (await p.catalog.listPortalLinks()).slice(0, p.config.linkCheckBatch);
  const results = new Map<string, LinkHealth>();
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, p.config.linkCheckConcurrency) }, async () => {
    while (i < links.length) {
      const l = links[i++]!;
      results.set(l.editionId, await p.linkChecker.check(l.url).catch((): LinkHealth => "broken"));
    }
  }));
  let recorded = 0;
  const broken: string[] = [];
  for (const [editionId, health] of results) {
    if (health === "broken") broken.push(editionId);
    if (p.catalog.recordLinkHealth) { await p.catalog.recordLinkHealth(editionId, health, now); recorded++; }
  }
  if (broken.length) p.log("warn", "broken portal links", { count: broken.length });
  return { checked: results.size, broken, recorded };
}

/** 5. Budget rollup: aggregate yesterday's AI/SMS spend per day; flag an overspend. Re-running overwrites the same day (idempotent). */
export async function rollupBudgets(p: JobPorts): Promise<JobResult<{ days: RollupRow[]; alert: boolean }>> {
  if (!p.billing.dailyUsage) return { skipped: "billing exposes no dailyUsage" };
  const today = new Date(Date.UTC(p.now().getUTCFullYear(), p.now().getUTCMonth(), p.now().getUTCDate()));
  const rows = await p.billing.dailyUsage(new Date(+today - 2 * DAY), today);
  if (p.billing.saveRollup) await p.billing.saveRollup(rows);
  const yesterday = rows.find((r) => r.day === isoDay(new Date(+today - DAY)));
  const alert = !!yesterday && p.config.dailyAiCostAlertMicroUsd > 0 && yesterday.costMicroUsd > p.config.dailyAiCostAlertMicroUsd;
  if (alert) p.log("error", "daily AI cost above alert threshold", { costMicroUsd: yesterday!.costMicroUsd });
  return { days: rows, alert };
}

/**
 * Payment reconciliation: the safety net for missed or failed webhooks. Looks back three days so a payment whose webhook
 * handling failed is applied within the hour. Idempotent: an order already paid and active is left alone.
 */
export async function reconcilePayments(p: JobPorts): Promise<JobResult<{ checked: number; healed: string[]; mismatches: number; missingOrders: number; errors: string[] }>> {
  if (!p.billing.reconcilePayments) return { skipped: "billing exposes no reconcilePayments" };
  let r;
  try { r = await p.billing.reconcilePayments(new Date(+p.now() - 3 * DAY), p.now()); }
  catch (e) { return { skipped: `payments not configured: ${e instanceof Error ? e.message : "error"}` }; }
  if (r.healed.length) p.log("warn", "payments applied by reconciliation (webhook was missed)", { orders: r.healed });
  if (r.mismatches.length || r.missingOrders.length || r.errors.length) p.log("error", "payment reconciliation needs finance review", { mismatches: r.mismatches, missingOrders: r.missingOrders, errors: r.errors });
  return { checked: r.checked, healed: r.healed, mismatches: r.mismatches.length, missingOrders: r.missingOrders.length, errors: r.errors };
}

/** 6. Scholarship expiry: published editions past their deadline (or whose cycle year has ended) are archived. Idempotent per edition. */
export async function expireScholarships(p: JobPorts): Promise<JobResult<{ expired: string[]; dryRun: boolean }>> {
  const now = p.now();
  const year = now.getUTCFullYear();
  const due = (await p.catalog.listScholarshipEditions()).filter((e) => e.reviewStatus === "published" && (e.deadlineAt ? Date.parse(e.deadlineAt) < +now : e.cycle < year));
  const expired: string[] = [];
  for (const e of due) {
    if (!p.catalog.expireScholarshipEdition) continue;
    const expire = p.catalog.expireScholarshipEdition;
    const run = await runClaimed(p.runs, `scholarship-expire:${e.id}`, async () => {
      await expire(e.id);
      await p.events.emit("scholarship.expired", { scholarshipEditionId: e.id });
    });
    if (run.ran) expired.push(e.id);
  }
  return { expired: p.catalog.expireScholarshipEdition ? expired : due.map((e) => e.id), dryRun: !p.catalog.expireScholarshipEdition };
}

/**
 * 7. Retention (GDPR / NDPR storage limitation), run daily. Anonymous visitor sessions and their chats after 30 days; signed-in chat
 * after 12 months of inactivity; audit log rows after 24 months (the database refuses to delete newer ones, and the configured window
 * can never be set below 730 days). Each purge is independent: one failing does not stop the others, and the run reports all three.
 */
export async function runRetention(p: JobPorts): Promise<JobResult<{ anonymousSessions: number; anonymousChats: number; chats: number; auditRows: number; failed: string[]; cutoffs: Record<string, string> }>> {
  if (!p.retention) return { skipped: "no retention capability (database not configured)" };
  const now = p.now();
  // The day counts as done only when all three purges succeeded: with a failed step the day stays open for a retry (purges are repeatable).
  const run = await runClaimed(p.runs, `retention:${isoDay(now)}`, () => purgeExpired(p, now), (out) => out.failed.length === 0);
  return run.ran ? run.result : { skipped: "already ran today" };
}
async function purgeExpired(p: JobPorts, now: Date) {
  const cut = (days: number) => new Date(+now - days * DAY);
  const cutoffs = { anonymousSessions: cut(p.config.anonymousSessionRetentionDays), chats: cut(p.config.chatRetentionDays), auditRows: cut(p.config.auditRetentionDays) };
  const out = { anonymousSessions: 0, anonymousChats: 0, chats: 0, auditRows: 0, failed: [] as string[], cutoffs: Object.fromEntries(Object.entries(cutoffs).map(([k, v]) => [k, v.toISOString()])) };
  const step = async (name: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { out.failed.push(name); p.log("error", "retention step failed", { step: name, err: e instanceof Error ? e.name : "error" }); }
  };
  await step("anonymous_sessions", async () => { const r = await p.retention!.purgeAnonymousSessions(cutoffs.anonymousSessions); out.anonymousSessions = r.sessions; out.anonymousChats = r.conversations; });
  await step("chats", async () => { out.chats = await p.retention!.purgeConversations(cutoffs.chats); });
  await step("audit_log", async () => { out.auditRows = await p.retention!.purgeAuditLogs(cutoffs.auditRows); });
  if (out.failed.length) p.log("warn", "retention finished with failures", { failed: out.failed });
  return out;
}
