import type { AdmissionPeriod, Program, ProgramEdition, University } from "@/contracts";

export const fixtureUniversities: University[] = [
  { id: "uni_nordtest", name: "Nordtest University", slug: "nordtest-university", universityCode: "NT", country: "SE", city: "Testholm", website: "https://nordtest.example.edu", timeZone: "Europe/Stockholm", partnership: true, status: "active" },
  { id: "uni_vastra", name: "Västra Synthetic Institute", slug: "vastra-synthetic-institute", universityCode: "VS", country: "SE", city: "Fiktiv", website: "https://vastra.example.edu", timeZone: "Europe/Stockholm", partnership: false, status: "active" },
];
export const fixtureAdmissionPeriods: AdmissionPeriod[] = [
  { id: "ap_ht2027", portalPeriodId: "31", portalPeriodCode: "HT_2027", label: "Autumn 2027", term: "autumn", year: 2027, status: "open" },
];
export const fixturePrograms: Program[] = [
  { id: "prog_ds", slug: "data-science-msc", universityId: "uni_nordtest", name: "Data Science (MSc)", level: "master", field: "computer_science", language: "en", credits: 120, durationMonths: 24, studyPace: "full_time", keywords: ["data", "machine learning"], status: "active" },
  { id: "prog_sd", slug: "sustainable-design-msc", universityId: "uni_vastra", name: "Sustainable Design (MSc)", level: "master", field: "design", language: "en", credits: 120, durationMonths: 24, studyPace: "full_time", keywords: ["design", "sustainability"], status: "active" },
];
const deadline = (at: string) => ({ at, timeZone: "Europe/Stockholm", label: "Application deadline" });
export const fixtureEditions: ProgramEdition[] = [
  {
    id: "ed_ds_ht2027", programId: "prog_ds", programCode: "NT-DS-27", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: "ap_ht2027",
    status: "open", reviewStatus: "published",
    deadlines: { application: deadline("2027-01-15T23:59:00+01:00"), documents: deadline("2027-02-01T23:59:00+01:00") },
    tuition: { tuitionTotal: { amountMinor: 30000000, currency: "SEK" }, tuitionFirstInstalment: { amountMinor: 7500000, currency: "SEK" }, applicationFee: { amountMinor: 90000, currency: "SEK" }, euFree: true },
    requirements: {
      degree: { minLevel: "bachelor", acceptedFields: ["computer_science", "mathematics", "engineering"], mandatory: true },
      grade: { minimum: { scale: "gpa_4", value: 3.0 }, mandatory: false },
      languages: [{ test: "ielts_academic", minOverall: 6.5, minSubscore: 5.5, exemptions: [], mandatory: true }],
      prerequisites: [{ subject: "mathematics", minCredits: 15, mandatory: true }],
      documents: [
        { type: "sop", required: true, wordLimit: 600, aiAssistance: "allowed" },
        { type: "cv", required: true, pageLimit: 2, aiAssistance: "allowed" },
      ],
      selectionCriteria: ["Academic record", "Motivation"], otherNotes: [],
    },
    portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "31", programCode: "NT-DS-27", linkHealth: "ok" },
    sources: [], needsVerification: [],
  },
  {
    id: "ed_sd_ht2027", programId: "prog_sd", programCode: "VS-SD-27", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: "ap_ht2027",
    status: "open", reviewStatus: "published",
    deadlines: { application: deadline("2027-01-15T23:59:00+01:00") },
    tuition: { euFree: true, tuitionTotal: { amountMinor: 24000000, currency: "SEK" } },
    requirements: {
      degree: { minLevel: "bachelor", acceptedFields: ["design", "architecture"], mandatory: true },
      languages: [{ test: "toefl_ibt", minOverall: 90, exemptions: [], mandatory: true }],
      prerequisites: [], documents: [{ type: "portfolio", required: true, aiAssistance: "unspecified" }], selectionCriteria: [], otherNotes: [],
    },
    portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "31", programCode: "VS-SD-27", linkHealth: "ok" },
    sources: [], needsVerification: [],
  },
];
