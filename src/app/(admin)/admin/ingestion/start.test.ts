import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { createIngestionService, getIngestion, setIngestionService } from "@/modules/ingestion";
import { resetStore } from "../catalog/_lib/store";
import { getCatalog, resetCatalogMemory } from "@/modules/catalog";
import type { CatalogPort } from "@/modules/ingestion";
import type { FormState } from "@/components/ui/form-state";
import { bulkAcceptNew, publishReviewedEditions, startIngestion } from "./actions";

async function start(body: Record<string, string>): Promise<{ state?: FormState; redirect?: string }> {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) fd.set(k, v);
  try { return { state: await startIngestion({ ok: true }, fd) }; } catch (e) {
    const d = (e as { digest?: string }).digest;
    if (d?.startsWith("NEXT_REDIRECT")) return { redirect: decodeURIComponent(d.split(";")[2]) };
    throw e;
  }
}
const HTML = '<html><body><div class="programcard"><h3>Data Science</h3></div></body></html>';
const mode = process.env.MODULE_INGESTION;
const keys = { e: process.env.INNGEST_EVENT_KEY, s: process.env.INNGEST_SIGNING_KEY };

beforeEach(() => {
  resetStore(); resetCatalogMemory();
  process.env.MODULE_INGESTION = "real"; setIngestionService(createIngestionService({ catalog: getCatalog() as unknown as CatalogPort })); // a fresh real service per test
  delete process.env.INNGEST_EVENT_KEY; delete process.env.INNGEST_SIGNING_KEY;
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => ({ id: "s", userId: "u_admin", anonymousId: null, roles: ["admin"], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }) }));
});
afterEach(() => {
  if (mode === undefined) delete process.env.MODULE_INGESTION; else process.env.MODULE_INGESTION = mode;
  if (keys.e === undefined) delete process.env.INNGEST_EVENT_KEY; else process.env.INNGEST_EVENT_KEY = keys.e;
  if (keys.s === undefined) delete process.env.INNGEST_SIGNING_KEY; else process.env.INNGEST_SIGNING_KEY = keys.s;
});

describe("Start run (admin ingestion)", () => {
  it("a portal listing without a URL is refused on the URL field, input kept", async () => {
    const r = await start({ kind: "portal_listing", url: "", capUsd: "25", pages: "10" });
    expect(r.redirect).toBeUndefined();
    expect(r.state).toMatchObject({ ok: false, fieldErrors: { url: expect.stringMatching(/address/i) } });
    expect((await getIngestion().listJobs()).jobs).toHaveLength(0);
  });
  it("a malformed URL, and CSV or manual HTML without content, are refused", async () => {
    expect((await start({ kind: "university_page", url: "not a url" })).state).toMatchObject({ ok: false, fieldErrors: { url: expect.any(String) } });
    expect((await start({ kind: "csv" })).state).toMatchObject({ ok: false, fieldErrors: { content: expect.any(String) } });
    expect((await start({ kind: "manual_html" })).state).toMatchObject({ ok: false, fieldErrors: { content: expect.any(String) } });
  });
  it("a URL run with no background jobs configured says so and creates no job", async () => {
    const r = await start({ kind: "portal_listing", url: "https://www.universityadmissions.se/listing" });
    expect(r.redirect).toBeUndefined();
    expect(r.state).toMatchObject({ ok: false, formError: expect.stringContaining("Background jobs are not configured") });
    expect(r.state?.formError).toContain("Manual paste");
    expect((await getIngestion().listJobs()).jobs).toHaveLength(0);
  });
  it("with background jobs configured the run is queued and listed", async () => {
    process.env.INNGEST_EVENT_KEY = "e"; process.env.INNGEST_SIGNING_KEY = "s";
    const r = await start({ kind: "portal_listing", url: "https://www.universityadmissions.se/listing" });
    expect(r.redirect).toContain("/admin/ingestion");
    const { jobs } = await getIngestion().listJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "portal_listing", status: "queued", sourceUrl: "https://www.universityadmissions.se/listing" });
  });
  it("pasted content is processed right away and listed with its counts", async () => {
    const before = (await getIngestion().listJobs()).jobs.length;
    const r = await start({ kind: "manual_html", content: HTML });
    expect(r.redirect).toContain("/admin/ingestion");
    const { jobs } = await getIngestion().listJobs();
    expect(jobs).toHaveLength(before + 1);
    expect(jobs.at(-1)?.status).not.toBe("queued");
  });
  it("bulk-accept of new programmes needs a reason, only takes new programmes with a source, and never publishes", async () => {
    const csv = "name,university,url\nAlpha Studies,Nordtest University,https://nordtest.example.edu/a\nNo Source Studies,Nordtest University,";
    const job = await getIngestion().startIngestion({ kind: "csv", content: csv, admissionPeriodId: "ap_ht2027" }, "u_admin");
    const call = async (fn: typeof bulkAcceptNew, body: Record<string, string>) => {
      const fd = new FormData(); for (const [k, v] of Object.entries(body)) fd.set(k, v);
      try { return { state: await fn({ ok: true }, fd) } as { state?: FormState; redirect?: string }; } catch (e) {
        const d = (e as { digest?: string }).digest;
        if (d?.startsWith("NEXT_REDIRECT")) return { redirect: decodeURIComponent(d.split(";")[2]!) } as { state?: FormState; redirect?: string };
        throw e;
      }
    };
    const noReason = await call(bulkAcceptNew, { jobId: job.id });
    expect(noReason.state).toMatchObject({ ok: false });
    const approved = async () => (await getIngestion().listReviewItems({ jobId: job.id })).items.filter((i) => i.status === "approved").length;
    // The confirmation step is enforced by the server: no tick, no count, or a count that no longer matches -> nothing is accepted.
    const noTick = await call(bulkAcceptNew, { jobId: job.id, reason: "Loading the autumn list", expected: "1" });
    expect(noTick.state).toMatchObject({ ok: false });
    expect(JSON.stringify(noTick.state)).toContain("Tick the confirmation box");
    const noCount = await call(bulkAcceptNew, { jobId: job.id, reason: "Loading the autumn list", confirm: "yes" });
    expect(noCount.state).toMatchObject({ ok: false });
    const stale = await call(bulkAcceptNew, { jobId: job.id, reason: "Loading the autumn list", confirm: "yes", expected: "2" });
    expect(stale.state?.formError).toMatch(/would now accept 1 new programmes, but you confirmed 2/);
    expect(await approved()).toBe(0);
    const r = await call(bulkAcceptNew, { jobId: job.id, reason: "Loading the autumn list", confirm: "yes", expected: "1" });
    expect(r.redirect).toContain("acceptedNew=1");
    expect(r.redirect).toContain("refused=1");
    const { items } = await getIngestion().listReviewItems({ jobId: job.id });
    expect(items.filter((i) => i.status === "approved")).toHaveLength(1);
    const pubNoTick = await call(publishReviewedEditions, { reason: "Autumn 2027 list reviewed" });
    expect(pubNoTick.state).toMatchObject({ ok: false });
    const pub = await call(publishReviewedEditions, { reason: "Autumn 2027 list reviewed", confirm: "yes" });
    expect(pub.redirect).toContain("published=0");
  });
});
