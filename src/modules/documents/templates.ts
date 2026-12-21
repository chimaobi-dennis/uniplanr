import type { WritingTemplate } from "./types";

/** Starter writing templates, free for every plan. Unknowns are visible [placeholders]; the student fills them. */
export const SEED_TEMPLATES: WritingTemplate[] = [
  {
    id: "tpl_sop_v1", docType: "sop", title: "Statement of purpose skeleton", language: "en", status: "published", version: 1,
    guidance: ["State the programme and university by name.", "Use one concrete story per paragraph.", "Keep to the word limit."],
    body: [
      "[Opening: the moment or question that led you to this field]",
      "[Academic background: degree, institution, one project or thesis result]",
      "[Why this programme: two specific courses or focus areas that fit your goals]",
      "[Why Sweden and this university]",
      "[Goals after graduation]",
    ].join("\n\n"),
  },
  {
    id: "tpl_cv_v1", docType: "cv", title: "CV skeleton", language: "en", status: "published", version: 1,
    guidance: ["Reverse-chronological.", "Dates must match your transcripts and other documents."],
    body: ["[Name and contact]", "[Education: degree, institution, years, grade]", "[Experience: role, organisation, years, 2-3 outcomes]", "[Projects]", "[Skills and languages with test scores]"].join("\n\n"),
  },
  {
    id: "tpl_motivation_v1", docType: "motivation_letter", title: "Motivation letter skeleton", language: "en", status: "published", version: 1,
    guidance: ["One page.", "Address the selection criteria directly."],
    body: ["[Why you are applying]", "[What you bring: evidence for each selection criterion]", "[What you will contribute and gain]", "[Closing]"].join("\n\n"),
  },
  {
    id: "tpl_essay_v1", docType: "scholarship_essay", title: "Scholarship essay skeleton", language: "en", status: "published", version: 1,
    guidance: ["Answer the prompt in the first paragraph.", "Link your goals to the funder's mission."],
    body: ["[Direct answer to the prompt]", "[Evidence: a leadership or impact story with real numbers]", "[Link to the funder's mission]", "[Plan for after your studies]"].join("\n\n"),
  },
];
