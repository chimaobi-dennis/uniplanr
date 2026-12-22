import { describe, expect, it } from "vitest";
import { resolveLegacyUrl } from "./legacy-redirects";

const cases: [string, string | null][] = [
  ["/pages/programs", "/programs"],
  ["/pages/programs/", "/programs"],
  ["/Pages/Programs", "/programs"],
  ["/pages/programs?search=biology", "/programs?q=biology"],
  ["/pages/program-details/programs", "/programs"],
  ["/pages/program-details/programs?slug=aquatic-ecology", "/programs?q=aquatic-ecology"],
  ["/pages/program-details/programs?programCode=LNU-AE-26", "/programs?q=LNU-AE-26"],
  ["/pages/study-destinations", "/study-destinations"],
  ["/pages/study-destinations/sweden", "/study-destinations"],
  ["/pages/university/partnerships", "/partnerships"],
  ["/pages/legal/terms-conditions", "/legal/terms"],
  ["/pages/legal/privacy-policy", "/legal/privacy"],
  ["/pages/documents/contact-us", "/contact"],
  ["/pages/admissions", "/programs"],
  ["/pages/scholarships", "/programs?scholarship=1"],
  ["/blog/home", "/guides"],
  ["/blog/how-to-apply-to-swedish-universities", "/guides/how-to-apply-to-swedish-universities"],
  ["/blog/category/visas", "/guides"],
  ["/blog/tag/sweden", "/guides"],
  ["/forum/home", "/"],
  ["/forum/question.show", "/"],
  ["/forum/tags", "/"],
  ["/pages/unknown-thing", null],
  ["/programs", null],
];

describe("legacy redirect map", () => {
  it.each(cases)("%s -> %s", (url, to) => {
    const u = new URL(url, "https://x.test");
    expect(resolveLegacyUrl(u.pathname, u.searchParams)?.to ?? null).toBe(to);
  });
  it("asks for a catalog lookup on programme detail URLs", () => {
    expect(resolveLegacyUrl("/pages/program-details/programs", "slug=data-science-msc")?.lookup).toBe("data-science-msc");
  });
});
