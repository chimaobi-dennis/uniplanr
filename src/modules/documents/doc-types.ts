import type { DocumentTypeDef } from "./types";

/** Canonical document_type catalogue (LEGACY_PARITY M7). Admin-editable data in production; this is the seed. */
export const DOCUMENT_TYPES: DocumentTypeDef[] = [
  { key: "sop", name: "Statement of purpose", abbreviation: "SOP", instructions: "Explain why this programme, what you bring and where it leads.", writable: true, uploadable: true },
  { key: "cv", name: "Curriculum vitae", abbreviation: "CV", instructions: "Concise, reverse-chronological, matching your transcripts.", writable: true, uploadable: true },
  { key: "motivation_letter", name: "Motivation letter", instructions: "Your reasons for applying, tied to the programme.", writable: true, uploadable: true },
  { key: "scholarship_essay", name: "Scholarship essay", instructions: "Answer the funder's prompt directly.", writable: true, uploadable: true },
  { key: "lor", name: "Letter of recommendation", abbreviation: "LOR", instructions: "Written and signed by the referee, not by you.", writable: false, uploadable: true },
  { key: "recommendation_request", name: "Reference request letter", instructions: "A short note asking a referee to write for you.", writable: true, uploadable: false },
  { key: "transcript", name: "Transcript", instructions: "Official transcript from your institution.", writable: false, uploadable: true },
  { key: "degree_certificate", name: "Degree certificate", instructions: "Copy of your degree certificate.", writable: false, uploadable: true },
  { key: "passport", name: "Passport", instructions: "Photo page of a valid passport.", writable: false, uploadable: true },
  { key: "language_test", name: "Language test result", instructions: "Official score report.", writable: false, uploadable: true },
  { key: "portfolio", name: "Portfolio", instructions: "As requested by the programme.", writable: false, uploadable: true },
  { key: "other", name: "Other document", instructions: "Anything else the programme asks for.", writable: false, uploadable: true },
];
export const getDocumentType = (key: string) => DOCUMENT_TYPES.find((t) => t.key === key);
export const isWritableType = (key: string) => getDocumentType(key)?.writable ?? false;
