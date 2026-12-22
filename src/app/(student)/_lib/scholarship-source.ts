import type { ScholarshipEdition, Scholarship } from "@/contracts";

/**
 * Port: no module exposes scholarship reads yet (Ask: catalog.getScholarshipEdition / listScholarshipEditions).
 * Until it does, this synthetic fixture lets the detail view render; swap `getScholarshipView` to the module.
 */
export interface ScholarshipView { scholarship: Scholarship; edition: ScholarshipEdition }

const fixture: ScholarshipView = {
  scholarship: { id: "sch_1", slug: "nordic-excellence", name: "Nordic Excellence Scholarship", funder: "Nordtest University", kind: "university", universityId: "uni_nordtest" },
  edition: {
    id: "sch_ed_1", scholarshipId: "sch_1", cycle: 2027, amountText: "Full tuition waiver", reviewStatus: "published", needsVerification: [], sources: [],
    requirements: {
      applicationMode: "separate_application", applyUrl: "https://nordtest.example.edu/scholarships/apply", needsAccount: true, eligibility: [], selectionCriteria: [{ criterion: "Academic merit" }, { criterion: "Motivation" }],
      documents: [{ type: "cv", required: true, pageLimit: 2, aiAssistance: "allowed" }, { type: "transcript", required: true, aiAssistance: "unspecified" }],
      essayPrompts: [{ id: "p1", prompt: "Describe how this programme fits your goals and how you will contribute back to your community.", wordLimit: 500, evaluationEmphasis: "Clarity of goals" }],
      references: { count: 2, whoMayWrite: "A professor or employer", submission: "Referees upload directly to the application form." },
      deadlines: { submission: { at: "2027-02-01T23:59:00+01:00", timeZone: "Europe/Stockholm", label: "Scholarship deadline" }, relationToAdmission: "fixed_date" },
      award: { coverage: ["tuition"], conditions: ["Full-time study"], obligations: [] }, unknownFields: [],
    },
  },
};

export async function getScholarshipView(id: string): Promise<ScholarshipView | null> {
  return id === fixture.edition.id ? fixture : null;
}
