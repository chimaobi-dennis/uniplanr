import { Inngest } from "inngest";

/** One Inngest client. Keys come from INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY (read by the SDK); locally the dev server needs none. */
export const inngest = new Inngest({ id: "uniplanr" });

/** Events other code may send to trigger jobs on demand (admin "run now" buttons). */
export const JOB_EVENTS = {
  deadlineScan: "uniplanr/jobs.deadline-scan",
  rollForward: "uniplanr/jobs.roll-forward",
  ingestionRefresh: "uniplanr/jobs.ingestion-refresh",
  documentPurge: "uniplanr/jobs.document-purge",
  linkHealth: "uniplanr/jobs.link-health",
  budgetRollup: "uniplanr/jobs.budget-rollup",
  scholarshipExpiry: "uniplanr/jobs.scholarship-expiry",
} as const;
