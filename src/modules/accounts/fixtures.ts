import type { Session, StudentProfile } from "@/contracts";
export const fixtureSession: Session = { id: "sess_1", userId: "user_1", anonymousId: null, roles: ["student"], twoFactorVerified: false, expiresAt: "2027-01-01T00:00:00Z" };
export const fixtureProfile: StudentProfile = {
  id: "prof_1", userId: "user_1", anonymousId: null, version: 1,
  personal: { displayName: "Test Student", nationality: "NG", residenceCountry: "NG", timeZone: "Africa/Lagos" },
  academic: {
    highestDegree: { level: "bachelor", field: "computer_science", country: "NG", completionYear: 2025, expected: false },
    grade: { scale: "gpa_5", value: 4.2 },
    coursework: [{ subject: "mathematics", credits: 21 }],
    languageTests: [{ test: "ielts_academic", overall: 7, year: 2026, planned: false }],
    workExperience: "2-3",
  },
  preferences: { desiredDegreeType: "master", interestKeywords: ["data", "machine learning"], desiredFields: ["computer_science"], studyEnvironments: [], targetIntake: "HT_2027" },
  updatedAt: "2026-12-01T00:00:00Z",
};
