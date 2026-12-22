import { describe, expect, it } from "vitest";
import { createCatalogFake } from "@/modules/catalog";
import { applyFilters, buildFacets, paginate, parseQuery, pickCurrent, similarPrograms, toSearchString } from "./search";
import { formatDeadline, formatDuration, formatMoney } from "./format";

const NOW = new Date("2026-12-22T09:00:00Z");
async function views() { return (await createCatalogFake().searchEditions({})).items; }

describe("catalogue search", () => {
  it("parses and round-trips query params", () => {
    const q = parseQuery({ q: "data", field: ["design", "x"], page: "3", sort: "name", scholarship: "1", tuitionMax: "abc" });
    expect(q).toMatchObject({ q: "data", fields: ["design", "x"], page: 3, sort: "name", scholarship: true, tuitionMax: undefined });
    expect(toSearchString(q)).toBe("?q=data&field=design&field=x&scholarship=1&sort=name&page=3");
    expect(toSearchString(parseQuery({}))).toBe("");
  });
  it("filters by text, field, city, intake, tuition, duration, deadline", async () => {
    const v = await views();
    const f = (r: Record<string, string>) => applyFilters(v, parseQuery(r), NOW).map((x) => x.program.slug);
    expect(f({ q: "data" })).toEqual(["data-science-msc"]);
    expect(f({ field: "design" })).toEqual(["sustainable-design-msc"]);
    expect(f({ city: "Testholm" })).toEqual(["data-science-msc"]);
    expect(f({ intake: "spring" })).toEqual([]);
    expect(f({ tuitionMax: "250000" })).toEqual(["sustainable-design-msc"]);
    expect(f({ durationMax: "12" })).toEqual([]);
    expect(f({ deadlineDays: "7" })).toEqual([]);
    expect(f({ deadlineDays: "30" })).toHaveLength(2);
    expect(f({ scholarship: "1" })).toEqual([]);
  });
  it("paginates and clamps page", () => {
    const p = paginate([1, 2, 3, 4, 5], 9, 2);
    expect(p).toEqual({ items: [5], total: 5, page: 3, pages: 3 });
  });
  it("picks one current edition per programme and builds facets", async () => {
    const v = await views();
    expect(pickCurrent([...v, ...v])).toHaveLength(2);
    expect(buildFacets(v).cities).toEqual(["Fiktiv", "Testholm"]);
  });
  it("finds similar programmes", async () => {
    const v = await views();
    expect(similarPrograms(v, v[0]!).map((x) => x.program.slug)).toEqual(["sustainable-design-msc"]);
  });
});

describe("formatting", () => {
  it("shows deadlines with the institution time zone", () => {
    expect(formatDeadline({ at: "2027-01-15T23:59:00+01:00", timeZone: "Europe/Stockholm" })).toBe("15 Jan 2027, 23:59 (Europe/Stockholm)");
  });
  it("formats money and duration", () => {
    expect(formatMoney({ amountMinor: 7500000, currency: "SEK" })).toMatch(/75,000/);
    expect(formatDuration(24)).toBe("2 years");
    expect(formatDuration(18)).toBe("18 months");
  });
});
