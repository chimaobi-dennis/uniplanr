import { describe, expect, it } from "vitest";
import { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "@/modules/catalog";
import type { ProgramEditionView } from "@/contracts";
import { buildClickEntry, checklistItems, checklistSummary, decideHandoff, isPortalUrl } from "./handoff";

const mk = (i: number, patch: Partial<ProgramEditionView["edition"]["portal"]> = {}): ProgramEditionView => {
  const edition = { ...fixtureEditions[i], portal: { ...fixtureEditions[i].portal, ...patch } };
  const program = fixturePrograms.find((p) => p.id === edition.programId)!;
  return { edition, program, university: fixtureUniversities.find((u) => u.id === program.universityId)! };
};
const urls = { addToBasket: "https://www.universityadmissions.se/intl/addtobasket?period=HT_2027&id=NT-DS-27", findOnPortal: "https://www.universityadmissions.se/intl/search?freeText=NT-DS-27" };
const NOW = "2026-12-22T09:00:00Z";
const period = fixtureAdmissionPeriods[0];

describe("decideHandoff", () => {
  it("opens the basket link when period open and link ok", () => {
    expect(decideHandoff(mk(0), period, urls, NOW)).toEqual({ ok: true, mode: "basket", warnings: [] });
  });
  it("blocks when the period is closed or not open yet", () => {
    expect(decideHandoff(mk(0), { ...period, status: "closed" }, urls, NOW)).toMatchObject({ ok: false, block: "period_closed" });
    expect(decideHandoff(mk(0), { ...period, status: "open", closesAt: "2026-12-01T00:00:00Z" }, urls, NOW)).toMatchObject({ ok: false, block: "period_closed" });
    expect(decideHandoff(mk(0), { ...period, status: "upcoming", opensAt: "2027-02-01T00:00:00Z" }, urls, NOW)).toMatchObject({ ok: false, block: "period_not_open" });
  });
  it("falls back to portal search for a broken link, and warns for unchecked", () => {
    expect(decideHandoff(mk(0, { linkHealth: "broken" }), period, urls, NOW)).toMatchObject({ ok: true, mode: "search_fallback" });
    expect(decideHandoff(mk(0, { linkHealth: "unchecked" }), period, urls, NOW)).toMatchObject({ mode: "basket", warnings: [expect.any(String)] });
  });
  it("handles unknown editions", () => {
    expect(decideHandoff(null, period, null, NOW)).toMatchObject({ ok: false, block: "edition_not_found" });
  });
});

describe("checklist", () => {
  it("tracks clicked and confirmed per programme and the portal limit", () => {
    const items = checklistItems([mk(0), mk(1)], new Set(["ed_ds_ht2027"]), new Set(["ed_sd_ht2027"]));
    expect(items.map((i) => i.state)).toEqual(["clicked", "confirmed"]);
    expect(checklistSummary(items, 4)).toMatchObject({ confirmed: 1, total: 2, overLimit: false, remainingSlots: 3 });
    expect(checklistSummary(items, 1).overLimit).toBe(true);
  });
});

describe("safety", () => {
  it("only redirects to the portal origin", () => {
    expect(isPortalUrl(urls.addToBasket)).toBe(true);
    expect(isPortalUrl("https://evil.example/?u=universityadmissions.se")).toBe(false);
    expect(isPortalUrl("http://www.universityadmissions.se/")).toBe(false);
  });
  it("the built URLs and click log carry no personal data", () => {
    const entry = buildClickEntry("user_1", "ed1", "basket", NOW, "plan");
    expect(Object.keys(entry).sort()).toEqual(["at", "editionId", "from", "mode", "userId"]);
    expect(urls.addToBasket).not.toMatch(/user|email|@|name/i);
    expect(buildClickEntry("u", "e", "basket", NOW, "<script>").from).toBeUndefined();
  });
});
