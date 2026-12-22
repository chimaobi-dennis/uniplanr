import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseListing } from "../portal/parse-listing";
import { addToBasketUrl, listingCrawlUrl, searchByCodeUrl } from "../portal/urls";
import { checkEditionLink, fakeLinkChecker } from "../portal/link-health";
import { parseSiTableText, parseSiWithFallback } from "../pdf/si-table";

const fx = (n: string) => readFileSync(join(__dirname, "../fixtures", n), "utf8");

describe("portal listing parser", () => {
  it("parses the legacy JSON wrapper (Luleå)", () => {
    const r = parseListing(fx("lulea-listing.json"));
    expect(r.totalCards).toBe(4);
    expect(r.skipped).toEqual([]);
    const p = r.programs[0];
    expect(p).toMatchObject({
      programCode: "LTU-97396",
      name: "Master Programme in Applied AI (Campus, Luleå)",
      university: "Luleå University of Technology",
      level: "master",
      language: "English",
      credits: 120,
      durationYears: 2,
      city: "Luleå",
      firstTuitionSek: 70000,
      totalTuitionSek: 280000,
      portalSelectionId: "MASTERHT26-LTU-97396",
    });
    expect(p.subjectAreas).toContain("Computer Science");
    expect(p.universityUrl).toMatch(/^https:\/\/www\.ltu\.se/);
  });
  it("parses raw HTML (KTH, 60 credits = 1 year)", () => {
    const r = parseListing(fx("kth-listing.html"));
    expect(r.programs.map((x) => x.programCode)).toEqual(["KTH-E1001", "KTH-E0701", "KTH-E0708", "KTH-E0724"]);
    expect(r.programs[0].credits).toBe(60);
    expect(r.programs[0].durationYears).toBe(1);
    expect(r.programs.every((x) => x.university.startsWith("KTH"))).toBe(true);
  });
  it("parses Swedish Defence University and returns no cards for empty input", () => {
    expect(parseListing(fx("defence-listing.html")).programs).toHaveLength(4);
    expect(parseListing("<html></html>")).toEqual({ programs: [], skipped: [], totalCards: 0 });
  });
  it("skips cards without a code instead of guessing", () => {
    const r = parseListing('<div class="searchresultcard"><h3 class="headline4">X</h3></div>');
    expect(r.programs).toHaveLength(0);
    expect(r.skipped[0].reason).toMatch(/code/);
  });
});

describe("portal URLs", () => {
  const ref = { periodCode: "HT_2027", periodId: "31", programCode: "LTU-97396" };
  it("builds add-to-basket and search URLs from data", () => {
    expect(addToBasketUrl(ref)).toBe("https://www.universityadmissions.se/intl/addtobasket?period=HT_2027&id=LTU-97396");
    expect(searchByCodeUrl(ref)).toBe("https://www.universityadmissions.se/intl/search?freeText=LTU-97396&period=31&sortBy=relevance");
    expect(listingCrawlUrl({ periodCode: "HT_2027", periodId: "31", page: 3 })).toContain("period=31");
    expect(listingCrawlUrl({ periodCode: "HT_2027", periodId: "31", page: 3 })).toContain("page=3");
  });
  it("encodes values and honours template overrides", () => {
    expect(addToBasketUrl({ ...ref, programCode: "A B&C" })).toContain("id=A%20B%26C");
    const t = { version: 2, baseUrl: "https://x.test/", addToBasket: "{base}/b/{periodCode}/{programCode}", searchByCode: "", listingCrawl: "" };
    expect(addToBasketUrl(ref, t)).toBe("https://x.test/b/HT_2027/LTU-97396");
  });
  it("fails loudly on a missing variable", () => {
    expect(() => addToBasketUrl({ periodCode: "a", periodId: "1" })).toThrow(/programCode/);
  });
});

describe("link health", () => {
  const ref = { periodCode: "HT_2027", periodId: "31", programCode: "LTU-97396" };
  it("shows Add only when ok", async () => {
    expect((await checkEditionLink("e1", ref, true, fakeLinkChecker(["LTU-97396"]))).showAddButton).toBe(true);
    const missing = await checkEditionLink("e1", ref, true, fakeLinkChecker([]));
    expect(missing.health).toBe("code_missing");
    expect(missing.showAddButton).toBe(false);
    expect((await checkEditionLink("e1", ref, false, fakeLinkChecker(["LTU-97396"]))).health).toBe("period_closed");
    expect((await checkEditionLink("e1", ref, true, fakeLinkChecker([], ["LTU-97396"]))).health).toBe("unreachable");
  });
});

describe("SI PDF table parser", () => {
  const text = readFileSync(join(__dirname, "../fixtures/si-sample.txt"), "utf8");
  it("parses pipe and tab layouts with headings and pages", () => {
    const r = parseSiTableText(text);
    expect(r.rows[0]).toMatchObject({ university: "Luleå University of Technology", programCode: "LTU-97396", credits: 120, page: 1 });
    expect(r.rows[1].notes).toBe("track A");
    const fhs = r.rows.filter((x) => x.university === "Swedish Defence University");
    expect(fhs.map((x) => x.programCode)).toEqual(["FHS-P2604", "FHS-P2601", null]);
    expect(fhs[0].page).toBe(2);
    expect(fhs[2]).toMatchObject({ programName: "Computational Linguistics (no code)", credits: 60 });
  });
  it("reports unreadable lines and only uses AI fallback when injected", async () => {
    const r = parseSiTableText(text);
    expect(r.unparsedLines.length).toBeGreaterThan(0);
    expect((await parseSiWithFallback(text)).aiUsed).toBe(false);
    let called = 0;
    const withAi = await parseSiWithFallback(text, async (lines) => {
      called = lines.length;
      return [{ university: "X", programName: "Recovered", programCode: null, credits: 60, notes: null, page: 2 }];
    });
    expect(called).toBeGreaterThan(0);
    expect(withAi.aiUsed).toBe(true);
    expect(withAi.rows.at(-1)?.programName).toBe("Recovered");
  });
});
