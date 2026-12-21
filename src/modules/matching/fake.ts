import type { MatchingApi } from "./api";
import { createMatchingReal, type MatchingDeps, type ScholarshipDataSource } from "./real";

/** In-memory scholarship source for the fake: one synthetic scholarship linked to the catalog fixtures. */
const fixtureScholarships: ScholarshipDataSource = {
  async listPublished() {
    return [{
      scholarship: { name: "Synthetic Global Scholarship" },
      edition: {
        id: "sch_ed_1", scholarshipId: "sch_1", cycle: 2027, reviewStatus: "published", needsVerification: [], sources: [],
        requirements: {
          applicationMode: "separate_application", eligibility: [{ kind: "degree_level", levels: ["bachelor"] }],
          documents: [], essayPrompts: [], selectionCriteria: [], unknownFields: [],
          deadlines: { relationToAdmission: "fixed_date", submission: { at: "2027-02-10T23:59:00+01:00", timeZone: "Europe/Stockholm" } },
        },
      },
      links: [{ scholarshipEditionId: "sch_ed_1", programEditionId: "ed_ds_ht2027", scope: "list", source: { url: "https://example.edu/synthetic" } }],
    }];
  },
};

/** The fake runs the real deterministic engine over the catalog fake: consumers see realistic verdicts. */
export function createMatchingFake(deps: MatchingDeps = {}): MatchingApi {
  return createMatchingReal({ scholarships: fixtureScholarships, now: () => new Date(process.env.MODULE_FAKE_NOW ?? "2026-12-22T09:00:00Z"), ...deps });
}
