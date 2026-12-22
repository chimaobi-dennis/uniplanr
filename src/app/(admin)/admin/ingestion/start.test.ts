import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { createIngestionService, getIngestion, setIngestionService } from "@/modules/ingestion";
import { resetStore } from "../catalog/_lib/store";
import { resetCatalogMemory } from "@/modules/catalog";
import type { FormState } from "@/components/ui/form-state";
import { startIngestion } from "./actions";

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
  process.env.MODULE_INGESTION = "real"; setIngestionService(createIngestionService()); // a fresh real service per test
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
});
