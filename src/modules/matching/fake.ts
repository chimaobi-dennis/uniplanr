import { createMatchingService, type MatchingService } from "./service";
import type { MatchEdition, MatchProfile, ScholarshipEdition } from "./types";

/** Synthetic fixtures only. Fixed dates keep tests deterministic: pass `now` ~ 2026-12-22. */
export const FIXTURE_EDITIONS: MatchEdition[] = [
  {
    id: "ed-cs-ai", programId: "p-cs-ai", programName: "MSc Artificial Intelligence (synthetic)", universityId: "u1",
    fieldKeys: ["computer_science", "artificial_intelligence"], keywords: ["machine learning", "ai"], intake: "2027-autumn", startDate: "2027-08-30",
    deadline: { instant: "2027-01-15T23:59:00+01:00", ianaTimeZone: "Europe/Stockholm" },
    tuition: { annualSek: 130000, totalSek: 260000, euEeaExempt: true },
    requirements: {
      degreeLevel: "bachelor", acceptedFields: { fields: ["computer_science", "software_engineering"], acceptRelated: true },
      language: { tests: [{ test: "IELTS", minOverall: 6.5, minSubscore: 5.5 }, { test: "TOEFL", minOverall: 90 }] },
      prerequisiteCredits: [{ area: "mathematics", credits: 15 }], unknown: [],
    },
  },
  {
    id: "ed-biz", programId: "p-biz", programName: "MSc Business Analytics (synthetic)", universityId: "u2",
    fieldKeys: ["business_administration", "data_science"], keywords: ["analytics"], intake: "2027-autumn",
    deadline: { instant: "2027-01-15T23:59:00+01:00", ianaTimeZone: "Europe/Stockholm" },
    tuition: { annualSek: 110000, euEeaExempt: true },
    requirements: { degreeLevel: "bachelor", language: { tests: [{ test: "IELTS", minOverall: 6.5 }] }, unknown: [] },
  },
];
export const FIXTURE_SCHOLARSHIPS: ScholarshipEdition[] = [{
  id: "sch-ed-1", scholarshipId: "sch-1", name: "Synthetic Global Scholarship", status: "published",
  deadline: { instant: "2027-02-10T23:59:00+01:00", ianaTimeZone: "Europe/Stockholm" },
  criteria: { nationalities: { allow: ["NG", "GH", "KE"] }, degreeLevels: ["bachelor"], unknown: [] },
  links: [{ programEditionId: "ed-cs-ai", status: "published", source: "synthetic" }, { programEditionId: "ed-biz", status: "draft", source: "synthetic" }],
}];
export const FIXTURE_PROFILE: MatchProfile = {
  nationality: "NG", degree: { level: "bachelor", status: "completed", fieldKey: "computer_science", institutionCountry: "NG" },
  languageTests: [{ test: "IELTS", overall: 7, subscoreMin: 6, takenOn: "2026-10-01" }],
  completedCredits: [{ area: "mathematics", credits: 20 }], interests: ["machine learning"], careerGoals: [], targetIntake: "2027-autumn",
};

export function createFakeMatching(now = new Date("2026-12-22T12:00:00Z")): MatchingService {
  return createMatchingService({
    editions: { list: async () => FIXTURE_EDITIONS }, scholarships: { list: async () => FIXTURE_SCHOLARSHIPS }, now: () => now,
  });
}
