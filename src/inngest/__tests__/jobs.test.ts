import { describe, expect, it, vi } from "vitest";
import { createEventBus } from "@/server/events";
import { checkLinkHealth, expireScholarships, purgeDeletedDocuments, rollupBudgets, runIngestionRefresh, runRetention, runRollForward, scanDeadlineReminders } from "../jobs";
import { DEFAULT_JOB_CONFIG, createMemoryRunLog, jobConfigFromEnv, type JobPorts } from "../ports";
import { httpLinkCheck } from "../ports-from-container";

const NOW = new Date("2026-12-22T09:00:00Z");
function ports(over: Partial<JobPorts> = {}): JobPorts {
  return {
    now: () => NOW, runs: createMemoryRunLog(), events: createEventBus(), log: () => undefined,
    notifications: { scheduleForDeadline: vi.fn(async () => undefined), tick: vi.fn(async () => undefined) },
    deadlines: { listBetween: vi.fn(async () => [
      { userId: "u1", ref: { type: "step", id: "s1" }, deadline: { at: "2027-01-15T22:59:00Z", timeZone: "Europe/Stockholm" } },
      { userId: "u2", ref: { type: "step", id: "s2" }, deadline: { at: "2027-01-20T22:59:00Z", timeZone: "Europe/Stockholm" } },
    ]) },
    ingestion: { startIngestion: vi.fn(async (s) => ({ id: `job-${s.admissionPeriodId}`, kind: s.kind, status: "queued", counts: {}, costCapMicroUsd: s.costCapMicroUsd })) as never },
    catalog: {
      listAdmissionPeriods: vi.fn(async () => [{ id: "p-open", label: "HT 2027", status: "open" as const }, { id: "p-closed", label: "VT 2026", status: "closed" as const }]),
      listPortalLinks: vi.fn(async () => [{ editionId: "e1", url: "https://x/1" }, { editionId: "e2", url: "https://x/2" }]),
      recordLinkHealth: vi.fn(async () => undefined),
      listScholarshipEditions: vi.fn(async () => [
        { id: "s-old", cycle: 2025, reviewStatus: "published" }, { id: "s-now", cycle: 2026, reviewStatus: "published" },
        { id: "s-draft", cycle: 2020, reviewStatus: "draft" }, { id: "s-dl", cycle: 2027, reviewStatus: "published", deadlineAt: "2026-12-01T00:00:00Z" },
      ]),
      expireScholarshipEdition: vi.fn(async () => undefined),
    },
    linkChecker: { check: vi.fn(async (u: string) => (u.endsWith("/2") ? "broken" : "ok")) },
    documents: { purgeDeleted: vi.fn(async () => 3) },
    billing: { dailyUsage: vi.fn(async () => [{ day: "2026-12-21", costMicroUsd: 9_000_000, calls: 10, failures: 1 }]), saveRollup: vi.fn(async () => undefined) },
    config: { ...DEFAULT_JOB_CONFIG }, ...over,
  };
}

describe("deadline reminder scan", () => {
  it("schedules every due deadline, ticks, and is idempotent per slot", async () => {
    const p = ports();
    expect(await scanDeadlineReminders(p, "s1")).toEqual({ scheduled: 2, failed: 0, ticked: true });
    expect(await scanDeadlineReminders(p, "s1")).toEqual({ skipped: "already ran for this slot" });
    expect(p.notifications.scheduleForDeadline).toHaveBeenCalledTimes(2);
    expect((await scanDeadlineReminders(p, "s2")).skipped).toBeUndefined();
  });
  it("one failing user does not stop the others", async () => {
    const p = ports();
    (p.notifications.scheduleForDeadline as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("boom"));
    expect(await scanDeadlineReminders(p, "x")).toMatchObject({ scheduled: 1, failed: 1 });
  });
  it("skips (not throws) when guides has no feed", async () => {
    expect(await scanDeadlineReminders(ports({ deadlines: undefined }))).toEqual({ skipped: expect.stringContaining("deadline feed") });
  });
});

describe("roll-forward and ingestion refresh", () => {
  it("rolls each open period forward once, with a per-run cost cap", async () => {
    const p = ports();
    const r = await runRollForward(p);
    expect(r).toMatchObject({ started: ["job-p-open"], capped: false });
    expect(p.ingestion.startIngestion).toHaveBeenCalledWith({ kind: "portal_listing", admissionPeriodId: "p-open", costCapMicroUsd: DEFAULT_JOB_CONFIG.perRunCostCapMicroUsd }, "system:jobs");
    const again = await runRollForward(p);
    expect(again).toMatchObject({ started: [], skippedPeriods: ["p-open"] });
  });
  it("also rolls forward an upcoming period whose opensAt has passed", async () => {
    const p = ports();
    (p.catalog.listAdmissionPeriods as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: "p-up", label: "VT", status: "upcoming", opensAt: "2026-12-01T00:00:00Z" }, { id: "p-future", label: "X", status: "upcoming", opensAt: "2027-06-01T00:00:00Z" }]);
    expect(await runRollForward(p)).toMatchObject({ started: ["job-p-up"] });
  });
  it("stops starting runs once the invocation budget is spent and never exceeds it", async () => {
    const p = ports({ config: { ...DEFAULT_JOB_CONFIG, perRunCostCapMicroUsd: 600, perInvocationCostCapMicroUsd: 1000 } });
    (p.catalog.listAdmissionPeriods as ReturnType<typeof vi.fn>).mockResolvedValue(["a", "b", "c"].map((id) => ({ id, label: id, status: "open" })));
    const r = await runIngestionRefresh(p);
    const caps = (p.ingestion.startIngestion as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0].costCapMicroUsd as number);
    expect(caps).toEqual([600, 400]);
    expect(r).toMatchObject({ started: ["job-a", "job-b"], capped: true, spentMicroUsd: 1000 });
  });
  it("refresh runs once per period per ISO week", async () => {
    const p = ports();
    expect((await runIngestionRefresh(p))).toMatchObject({ started: ["job-p-open"] });
    expect((await runIngestionRefresh(p))).toMatchObject({ started: [], skippedPeriods: ["p-open"] });
  });
});

describe("document purge", () => {
  it("purges older than the retention window, once a day", async () => {
    const p = ports();
    const r = await purgeDeletedDocuments(p);
    expect(r).toEqual({ purged: 3, cutoff: "2026-11-22T09:00:00.000Z" });
    expect(await purgeDeletedDocuments(p)).toEqual({ skipped: "already ran today" });
  });
  it("skips without the capability", async () => expect((await purgeDeletedDocuments(ports({ documents: {} }))).skipped).toBeTruthy());
});

describe("link health", () => {
  it("checks every link, records results, reports broken ones", async () => {
    const p = ports();
    expect(await checkLinkHealth(p)).toEqual({ checked: 2, broken: ["e2"], recorded: 2 });
    expect(p.catalog.recordLinkHealth).toHaveBeenCalledWith("e2", "broken", NOW);
    expect((await checkLinkHealth(p)).skipped).toBe("already ran this hour");
  });
  it("a checker that throws counts as broken; batch size is honoured", async () => {
    const p = ports({ linkChecker: { check: vi.fn(async () => { throw new Error("x"); }) }, config: { ...DEFAULT_JOB_CONFIG, linkCheckBatch: 1 } });
    expect(await checkLinkHealth(p)).toMatchObject({ checked: 1, broken: ["e1"] });
  });
  it("httpLinkCheck: ok, 404 broken, 503 not broken, network error broken, HEAD-not-allowed falls back to GET", async () => {
    const f = (status: number | Error) => (async () => { if (status instanceof Error) throw status; return new Response(null, { status }); }) as unknown as typeof fetch;
    expect(await httpLinkCheck("https://a", f(200))).toBe("ok");
    expect(await httpLinkCheck("https://a", f(404))).toBe("broken");
    expect(await httpLinkCheck("https://a", f(503))).toBe("ok");
    expect(await httpLinkCheck("https://a", f(new Error("dns")))).toBe("broken");
    const calls: string[] = [];
    const g = (async (_u: string, i: RequestInit) => { calls.push(i.method!); return new Response(null, { status: i.method === "HEAD" ? 405 : 200 }); }) as unknown as typeof fetch;
    expect(await httpLinkCheck("https://a", g)).toBe("ok");
    expect(calls).toEqual(["HEAD", "GET"]);
  });
});

describe("budget rollup", () => {
  it("saves rows and alerts above the threshold", async () => {
    const p = ports({ config: { ...DEFAULT_JOB_CONFIG, dailyAiCostAlertMicroUsd: 5_000_000 } });
    expect(await rollupBudgets(p)).toMatchObject({ alert: true });
    expect(p.billing.saveRollup).toHaveBeenCalledOnce();
    expect(await rollupBudgets(ports())).toMatchObject({ alert: false });
  });
  it("skips without dailyUsage", async () => expect((await rollupBudgets(ports({ billing: {} }))).skipped).toBeTruthy());
});

describe("scholarship expiry", () => {
  it("expires published editions past deadline or cycle year, once each, and announces them", async () => {
    const p = ports();
    const seen: string[] = [];
    p.events.on("scholarship.expired", (e) => { seen.push(e.scholarshipEditionId); });
    expect(await expireScholarships(p)).toEqual({ expired: ["s-old", "s-dl"], dryRun: false });
    expect(seen).toEqual(["s-old", "s-dl"]);
    expect(await expireScholarships(p)).toEqual({ expired: [], dryRun: false });
    expect(p.catalog.expireScholarshipEdition).toHaveBeenCalledTimes(2);
  });
  it("dry run reports what would expire when catalog cannot archive", async () => {
    const p = ports();
    p.catalog.expireScholarshipEdition = undefined;
    expect(await expireScholarships(p)).toEqual({ expired: ["s-old", "s-dl"], dryRun: true });
  });
});

describe("a job that fails midway is retried, not skipped as already run", () => {
  const boom = () => Promise.reject(new Error("boom"));
  it("deadline scan: a crash while sending leaves the slot open; it closes once the run finishes", async () => {
    const p = ports();
    (p.notifications.tick as ReturnType<typeof vi.fn>).mockImplementationOnce(boom);
    await expect(scanDeadlineReminders(p, "s1")).rejects.toThrow("boom");
    expect(await scanDeadlineReminders(p, "s1")).toEqual({ scheduled: 2, failed: 0, ticked: true });
    expect(await scanDeadlineReminders(p, "s1")).toEqual({ skipped: "already ran for this slot" });
  });
  it("document purge and link health run again after a failure", async () => {
    const p = ports();
    (p.documents.purgeDeleted as ReturnType<typeof vi.fn>).mockImplementationOnce(boom);
    await expect(purgeDeletedDocuments(p)).rejects.toThrow("boom");
    expect(await purgeDeletedDocuments(p)).toMatchObject({ purged: 3 });
    expect(await purgeDeletedDocuments(p)).toEqual({ skipped: "already ran today" });
    (p.catalog.listPortalLinks as ReturnType<typeof vi.fn>).mockImplementationOnce(boom);
    await expect(checkLinkHealth(p)).rejects.toThrow("boom");
    expect(await checkLinkHealth(p)).toMatchObject({ checked: 2 });
    expect((await checkLinkHealth(p)).skipped).toBe("already ran this hour");
  });
  it("roll-forward: a period whose ingestion failed to start, or was refused by the spending cap, is picked up next time", async () => {
    const p = ports();
    (p.ingestion.startIngestion as ReturnType<typeof vi.fn>).mockImplementationOnce(boom);
    await expect(runRollForward(p)).rejects.toThrow("boom");
    expect(await runRollForward(p)).toMatchObject({ started: ["job-p-open"], skippedPeriods: [] });
    expect(await runRollForward(p)).toMatchObject({ started: [], skippedPeriods: ["p-open"] });

    const q = ports({ config: { ...DEFAULT_JOB_CONFIG, perRunCostCapMicroUsd: 600, perInvocationCostCapMicroUsd: 1000 } });
    (q.catalog.listAdmissionPeriods as ReturnType<typeof vi.fn>).mockResolvedValue(["a", "b", "c"].map((id) => ({ id, label: id, status: "open" })));
    expect(await runRollForward(q)).toMatchObject({ started: ["job-a", "job-b"], capped: true });
    expect(await runRollForward(q)).toMatchObject({ started: ["job-c"], skippedPeriods: ["a", "b"], capped: false }); // c was not burnt by the cap
  });
  it("scholarship expiry: an edition whose archive failed is expired by the next run", async () => {
    const p = ports();
    (p.catalog.expireScholarshipEdition as ReturnType<typeof vi.fn>).mockImplementationOnce(boom);
    await expect(expireScholarships(p)).rejects.toThrow("boom");
    expect(await expireScholarships(p)).toEqual({ expired: ["s-old", "s-dl"], dryRun: false });
    expect(await expireScholarships(p)).toEqual({ expired: [], dryRun: false });
  });
  it("retention: a day with a failed purge stays open; a clean day is closed", async () => {
    const retention = { purgeAnonymousSessions: vi.fn(async () => ({ sessions: 1, conversations: 1 })), purgeConversations: vi.fn(async () => 2), purgeAuditLogs: vi.fn(async () => 3) };
    const p = ports({ retention });
    retention.purgeConversations.mockImplementationOnce(boom);
    expect(await runRetention(p)).toMatchObject({ failed: ["chats"], auditRows: 3 });
    expect(await runRetention(p)).toMatchObject({ failed: [], chats: 2 });
    expect(await runRetention(p)).toEqual({ skipped: "already ran today" });
  });
  it("a claim left behind by a killed process expires; a completed one never does", async () => {
    let t = +NOW;
    const runs = createMemoryRunLog(() => new Date(t), 30 * 60_000);
    expect(await runs.claim("k")).toBe(true); // the process dies here: no complete, no release
    t += 29 * 60_000;
    expect(await runs.claim("k")).toBe(false);
    t += 2 * 60_000;
    expect(await runs.claim("k")).toBe(true);
    await runs.complete("k");
    t += 24 * 3_600_000;
    expect(await runs.claim("k")).toBe(false);
  });
});

describe("job config", () => {
  it("reads numbers from env and ignores junk", () => {
    expect(jobConfigFromEnv({ JOB_INGEST_RUN_COST_CAP_MICRO_USD: "123", JOB_DOCUMENT_RETENTION_DAYS: "abc", JOB_LINK_CHECK_BATCH: "" })).toMatchObject({ perRunCostCapMicroUsd: 123, documentRetentionDays: 30, linkCheckBatch: DEFAULT_JOB_CONFIG.linkCheckBatch });
  });
});
