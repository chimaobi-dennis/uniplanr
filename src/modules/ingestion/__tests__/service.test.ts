import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createIngestionService, IngestionError } from "../service";
import { edition, f, facts, program } from "./helpers";

const lulea = readFileSync(join(__dirname, "../fixtures/lulea-listing.json"), "utf8");
const l = (code: string, name: string) => ({ programCode: code, name, university: "Luleå University of Technology", level: "master" as const, language: "English" });
const shift = (iso: string) => { const d = new Date(iso); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString(); };

describe("IngestionService", () => {
  it("startIngestion queues listing rows, refuses over the cost cap, tracks jobs", async () => {
    const s = createIngestionService();
    await expect(s.startIngestion({ kind: "portal_listing", content: lulea, costCapMicroUsd: 1 }, "a")).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    const job = await s.startIngestion({ kind: "portal_listing", content: lulea, costCapMicroUsd: 1_000_000 }, "a");
    expect(job).toMatchObject({ status: "needs_review", counts: { extracted: 4, queued: 4 } });
    expect((await s.listReviewItems({ jobId: job.id })).items).toHaveLength(4);
    const list = await s.listJobs();
    expect(list.totals).toMatchObject({ count: 1, byStatus: { needs_review: 1 } });
    expect(list.totals.estimatedCostMicroUsd).toBe(16000);
    const p1 = await s.listReviewItems({ jobId: job.id }, { limit: 3 });
    expect(p1.items).toHaveLength(3);
    expect((await s.listReviewItems({ jobId: job.id }, { limit: 3, cursor: p1.nextCursor! })).items).toHaveLength(1);
  });
  it("approve does not publish and cannot be repeated; reject needs a reason", async () => {
    const s = createIngestionService();
    const job = await s.startIngestion({ kind: "portal_listing", content: lulea }, "a");
    const [a, b] = (await s.listReviewItems({ jobId: job.id })).items;
    expect((await s.approve(a.id, "u1")).status).toBe("approved");
    await expect(s.approve(a.id, "u1")).rejects.toMatchObject({ code: "ALREADY_DECIDED" });
    await expect(s.reject(b.id, "u1", " ")).rejects.toBeInstanceOf(IngestionError);
    await s.reject(b.id, "u1", "wrong");
    expect(await s.rejectReason(b.id)).toBe("wrong");
  });
  it("prepareNextIntake returns diff/match/discontinued items with expected + anomalies", async () => {
    const s = createIngestionService();
    const progs = [program("p1", "Applied AI"), program("p2", "Robotics"), program("p3", "Optics")];
    const prev = progs.map((p, i) => edition(`e${i + 1}`, p.id, `LTU-${i + 1}`));
    const r = await s.prepareNextIntake({
      admissionPeriodId: "ht27", programs: progs, prevEditions: prev, actorId: "a",
      listings: [l("LTU-9001", "Applied AI"), l("LTU-9002", "Robotics")],
      newFacts: {
        "LTU-9001": facts({ deadlines: f([{ round: "main", at: shift("2027-01-15T23:59:00Z"), timeZone: "Europe/Stockholm" }]) }),
        "LTU-9002": facts({ deadlines: f([{ round: "main", at: shift("2027-01-15T23:59:00Z"), timeZone: "Europe/Stockholm" }]), tuitionTotal: f(400000) }),
      },
    });
    const by = Object.fromEntries(r.items.map((i) => [i.subject.label, i]));
    expect(by["Applied AI"]).toMatchObject({ kind: "edition_diff", anomalies: [] });
    expect(by["Applied AI"].diffs[0]).toMatchObject({ path: "deadlines", expected: true });
    expect(by["Robotics"].anomalies).toEqual(["fee_change_over_25pct"]);
    expect(r.items.find((i) => i.kind === "discontinued")?.anomalies).toEqual(["not_listed_this_year"]);
    await expect(s.prepareNextIntake({ admissionPeriodId: "x", programs: progs, prevEditions: prev, listings: [], newFacts: {}, costCapMicroUsd: 1, actorId: "a" })).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  });
  it("matchListing and SI helpers", async () => {
    const s = createIngestionService();
    const item = await s.matchListing(l("N-1", "Data Science - track Viz"), [program("p1", "Data Science"), program("p2", "Data Science - track ML")]);
    expect(item.kind).toBe("match_or_create");
    const rows = s.parseSiPdf({ text: "University | Programme | Code | Credits\nLuleå University of Technology | Applied AI | LTU-97396 | 120" });
    expect(rows[0]).toMatchObject({ programCode: "LTU-97396", credits: 120 });
    expect(s.matchSiRows(rows, [{ editionId: "e1", programCode: "LTU-97396", name: "x", university: "y", credits: 120 }])[0].kind).toBe("matched");
  });
});
