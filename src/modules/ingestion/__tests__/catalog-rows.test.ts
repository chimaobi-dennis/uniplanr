// @vitest-environment node
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the in-memory catalogue is the test double for the port
import { createCatalogMemory, seedState } from "@/modules/catalog/memory";
import { createIngestionService } from "../service";
import type { CatalogPort } from "../service";

const card = (name: string, code: string, extra = "") => `<div class="searchresultcard"><h3 class="headline4">${name}</h3><p class="universal_medium">120 Credits, Nordtest University, Location: Testholm</p>${code ? `<p><span class="subtitle">Application code:</span> ${code}</p>` : ""}<p><span class="subtitle">Level:</span> Master's level</p><p><span class="subtitle">Language of instruction:</span> English</p>${extra}<a class="external" href="https://nordtest.example.edu/ds">Programme page</a></div>`;
const setup = () => {
  const catalog = createCatalogMemory({ state: seedState() });
  const svc = createIngestionService({ catalog: catalog as unknown as CatalogPort });
  return { catalog, svc };
};

describe("pasted rows are matched against the catalogue", () => {
  it("an existing programme becomes a diff, never a second edition; unchanged rows queue nothing", async () => {
    const { svc } = setup();
    const job = await svc.startIngestion({ kind: "manual_html", content: card("Data Science (MSc)", "NT-DS-27"), admissionPeriodId: "ap_ht2027" }, "a");
    expect(job.counts).toMatchObject({ extracted: 1, matched: 1, queued: 0 }); // same code, nothing differs
    const changed = await svc.startIngestion({ kind: "manual_html", content: card("Data Science (MSc)", "NT-DS-28", `<p>Total tuition fee: 400 000 SEK</p>`), admissionPeriodId: "ap_ht2027" }, "a");
    const { items } = await svc.listReviewItems({ jobId: changed.id });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "edition_diff", subject: { id: "ed_ds_ht2027" } });
    expect(items[0]!.diffs.map((d) => d.path)).toContain("programCode");
  });
  it("matches by name when the code differs, ignoring case, brackets and language spelling", async () => {
    const { svc } = setup();
    const job = await svc.startIngestion({ kind: "manual_html", content: card("data science (msc)", "NT-OTHER-1"), admissionPeriodId: "ap_ht2027" }, "a");
    const { items } = await svc.listReviewItems({ jobId: job.id });
    expect(items[0]!.kind).toBe("edition_diff");
  });
  it("a truly new programme is a new_edition item; approving it creates one draft programme and edition, once", async () => {
    const { svc, catalog } = setup();
    const job = await svc.startIngestion({ kind: "manual_html", content: card("Quantum Basket Weaving", "NT-QBW-27"), admissionPeriodId: "ap_ht2027" }, "a");
    const [it] = (await svc.listReviewItems({ jobId: job.id })).items;
    expect(it).toMatchObject({ kind: "new_edition" });
    const before = (await catalog.listAllEditions()).length;
    const done = await svc.approve(it!.id, "u1");
    expect(done.subject.id).toBeTruthy();
    const all = await catalog.listAllEditions();
    expect(all).toHaveLength(before + 1);
    const created = all.find((v) => v.edition.id === done.subject.id)!;
    expect(created.edition.reviewStatus).toBe("draft");
    expect(created.edition.programCode).toBe("NT-QBW-27");
    // pasting it again now matches the draft instead of creating a duplicate
    const again = await svc.startIngestion({ kind: "manual_html", content: card("Quantum Basket Weaving", "NT-QBW-27"), admissionPeriodId: "ap_ht2027" }, "a");
    expect(again.counts).toMatchObject({ matched: 1, queued: 0 });
    expect(await catalog.listAllEditions()).toHaveLength(before + 1);
  });
  it("attaches the university page and a content hash as the source, with a quote", async () => {
    const { svc } = setup();
    const job = await svc.startIngestion({ kind: "manual_html", content: card("Quantum Basket Weaving", "NT-QBW-27") }, "a");
    const [it] = (await svc.listReviewItems({ jobId: job.id })).items;
    expect(it!.evidence[0]).toMatchObject({ url: "https://nordtest.example.edu/ds", quote: expect.stringContaining("Quantum Basket Weaving") });
    expect(it!.evidence[0]!.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("a card with no application code is skipped on a portal listing but kept on a manual paste; the run says how many were read", async () => {
    const { svc } = setup();
    const html = card("Has Code", "NT-HC-1") + card("No Code Yet", "");
    const portal = await svc.startIngestion({ kind: "portal_listing", content: html }, "a");
    expect(portal.counts).toMatchObject({ fetched: 2, extracted: 1, failed: 1 });
    expect(portal.notes?.join(" ")).toMatch(/Read 2 cards: 1 understood, 1 skipped/);
    expect(portal.notes?.join(" ")).toMatch(/missing application code/);
    const manual = await svc.startIngestion({ kind: "manual_html", content: html }, "a");
    expect(manual.counts).toMatchObject({ fetched: 2, extracted: 2, failed: 0 });
  });
  it("CSV rows are processed inline: matched, diffed, with the same review items", async () => {
    const { svc } = setup();
    const csv = [
      "Programme name,University,Code,Credits,Language,Fields,Tuition,Deadline,URL",
      '"Data Science (MSc)",Nordtest University,NT-DS-27,120,English,"computer science; data",300000,2027-01-15,https://nordtest.example.edu/ds',
      '"Data Science (MSc)",Nordtest University,NT-DS-27,120,English,,350000,2027-01-15,https://nordtest.example.edu/ds',
      "Brand New Programme,Nordtest University,,90,English,design,,2027-01-20,https://nordtest.example.edu/new",
      ",Nordtest University,,,,,,,",
    ].join("\n");
    const job = await svc.startIngestion({ kind: "csv", content: csv, admissionPeriodId: "ap_ht2027" }, "a");
    expect(job.status).toBe("needs_review");
    expect(job.counts).toMatchObject({ fetched: 4, extracted: 3, failed: 1 });
    const { items } = await svc.listReviewItems({ jobId: job.id });
    const diff = items.find((i) => i.kind === "edition_diff")!;
    expect(diff.diffs.map((d) => d.path)).toContain("tuition.total");
    expect(items.find((i) => i.subject.label === "Brand New Programme")).toMatchObject({ kind: "new_edition" });
    expect(job.notes?.join(" ")).toMatch(/missing programme name/);
  });
  it("JSON rows, including a collection-script file with the university at the top, are accepted; garbage is refused with a clear message", async () => {
    const { svc } = setup();
    const json = JSON.stringify({ university: { name: "Nordtest University" }, programmes: [{ name: "Fresh Thing", url: "https://nordtest.example.edu/f", credits: 120, language: "English", tuitionTotalSek: 200000 }] });
    const job = await svc.startIngestion({ kind: "university_page", content: json, admissionPeriodId: "ap_ht2027" }, "a");
    expect(job.counts).toMatchObject({ extracted: 1, queued: 1 });
    await expect(svc.startIngestion({ kind: "csv", content: "{not json" }, "a")).rejects.toMatchObject({ code: "INVALID" });
  });
  it("approving a row for an unknown university keeps the decision and says why nothing was written", async () => {
    const { svc } = setup();
    const job = await svc.startIngestion({ kind: "csv", content: "name,university,url\nX Programme,Nowhere University,https://x.example.edu/p", admissionPeriodId: "ap_ht2027" }, "a");
    const [it] = (await svc.listReviewItems({ jobId: job.id })).items;
    const r = await svc.approve(it!.id, "u1");
    expect(r.status).toBe("approved");
    expect(await svc.rejectReason(it!.id)).toMatch(/Not applied: university "Nowhere University"/);
  });
});

describe("bulk publish of reviewed editions", () => {
  it("publishes only drafts with every item decided and nothing left to verify; lists the rest with a reason", async () => {
    const { svc, catalog } = setup();
    const csv = [
      "name,university,code,deadline,tuition,url",
      "Alpha Studies,Nordtest University,NT-A-1,2027-01-15,100000,https://nordtest.example.edu/a",
      "Beta Studies,Nordtest University,NT-B-1,2027-01-15,100000,https://nordtest.example.edu/b",
    ].join("\n");
    const job = await svc.startIngestion({ kind: "csv", content: csv, admissionPeriodId: "ap_ht2027" }, "a");
    const [a, b] = (await svc.listReviewItems({ jobId: job.id })).items;
    const ea = (await svc.approve(a!.id, "u1")).subject.id!;
    const none = await svc.publishAllReviewed("u1");
    // requirements are still unverified on a brand-new draft, so nothing goes live by accident
    expect(none.published).toEqual([]);
    expect(none.skipped.find((s) => s.editionId === ea)?.reason).toMatch(/needs verification: requirements/);
    // a manager clears the last thing to verify, then it is publishable; the undecided one still is not
    const cur = (await catalog.getEditionAdmin(ea))!.view.edition;
    await catalog.saveEditionDraft({ ...cur, needsVerification: [] }, "u1");
    const r = await svc.publishAllReviewed("u1");
    expect(r.published).toEqual([ea]);
    expect((await catalog.getEditionAdmin(ea))!.view.edition.reviewStatus).toBe("published");
    expect(b!.status).toBe("pending");
    await expect(svc.publishAllReviewed("")).rejects.toMatchObject({ code: "INVALID" });
  });
});
