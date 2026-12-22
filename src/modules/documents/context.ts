import { createHash } from "node:crypto";
import { DocumentContextSchema, AppError } from "@/contracts";
import type { DocumentContext, DocumentRequirement, DocumentTarget, StudentProfile } from "@/contracts";
import type { DocumentsDeps } from "./ports";
import type { ProjectRecord } from "./repo";
import { sanitiseUntrusted } from "./injection";
import { getDocumentType } from "./doc-types";
import { normalise } from "./text";

export const CONTEXT_FORMAT_VERSION = "doc-ctx/1";

/** Internal, richer than the contract: carries the text snippets prompts need. The contract `context` is what the student can inspect. */
export interface ContextBundle {
  context: DocumentContext;
  /** Focus areas / keywords from the catalogue the draft may cite. */
  focusAreas: string[];
  /** Verbatim source text the draft may cite as programme facts. */
  programmeCorpus: string;
  facts: { programmeName: string; universityName: string; credits?: number; durationMonths?: number; money: number[] };
  knowledge: { id: string; title: string; snippet: string; stale: boolean }[];
  otherDocuments: { id: string; docType: string; label: string; excerpt: string; flags: string[]; source: "project" | "upload" }[];
  /** Everything the student actually told us (profile, answers, stories): the only allowed source of personal facts. */
  studentCorpus: string;
  aiPolicy: { level: DocumentRequirement["aiAssistance"]; note?: string };
  wordLimit?: number;
  pageLimit?: number;
}

const PROFILE_FIELDS_USED = ["academic.highestDegree", "academic.grade", "academic.languageTests", "academic.workExperience", "academic.coursework", "preferences.interestKeywords", "preferences.desiredFields"];
export const FIELDS_NEVER_SENT = ["name", "date of birth", "phone", "passport details", "other students' documents"];

function profileSummary(p: StudentProfile | null): Record<string, unknown> {
  if (!p) return {};
  const a = p.academic;
  return {
    highestDegree: a.highestDegree ? { level: a.highestDegree.level, field: a.highestDegree.field, institution: a.highestDegree.institution, completionYear: a.highestDegree.completionYear, expected: a.highestDegree.expected } : undefined,
    grade: a.grade, languageTests: a.languageTests?.filter((t) => !t.planned).map((t) => ({ test: t.test, overall: t.overall, year: t.year })),
    workExperience: a.workExperience, coursework: a.coursework?.slice(0, 12),
    interests: p.preferences.interestKeywords, desiredFields: p.preferences.desiredFields, nationality: p.personal.nationality,
  };
}

function reqFor(type: string, base: DocumentRequirement | undefined): DocumentRequirement {
  return base ?? { type, required: false, aiAssistance: "unspecified" };
}

export async function buildContextBundle(deps: DocumentsDeps, rec: ProjectRecord): Promise<ContextBundle> {
  const { project, meta } = rec;
  const target: DocumentTarget = project.target;
  const userId = project.userId;
  const typeName = getDocumentType(project.docType)?.name ?? project.docType;

  let requirement: DocumentRequirement;
  let targetFacts: DocumentContext["targetFacts"];
  let appliedProgramEditionId: string | undefined;
  let programmeCorpus = "";
  let focusAreas: string[] = [];
  let facts: ContextBundle["facts"] = { programmeName: "", universityName: "", money: [] };
  let selectionCriteria: string[] = [];

  async function programmeFacts(editionId: string) {
    const view = await deps.catalog.getEdition(editionId);
    if (!view) throw new AppError("not_found", "Programme edition not found");
    const { edition, program, university } = view;
    const money = [edition.tuition.tuitionTotal, edition.tuition.tuitionFirstInstalment, edition.tuition.applicationFee].filter(Boolean).map((m) => m!.amountMinor / 100);
    return { view, edition, program, university, money };
  }

  if (target.type === "program_edition") {
    const { edition, program, university, money } = await programmeFacts(target.id);
    requirement = reqFor(project.docType, edition.requirements.documents.find((d) => d.type === project.docType));
    selectionCriteria = edition.requirements.selectionCriteria;
    focusAreas = [...new Set([program.field, ...program.keywords, ...(program.courses ?? [])])];
    const ed = program.editorial;
    programmeCorpus = [program.name, university.name, program.field, ...program.keywords, ...(program.courses ?? []), ed?.about, ed?.career, ed?.campus, ed?.studentLife, ...selectionCriteria, requirement.instructions].filter(Boolean).join("\n");
    facts = { programmeName: program.name, universityName: university.name, credits: program.credits, durationMonths: program.durationMonths, money };
    const quote = requirement.provenance?.source;
    targetFacts = {
      name: program.name, university: university.name, description: ed?.about, courses: program.courses ?? [], selectionCriteria,
      guidanceQuotes: quote ? [quote] : [],
    };
  } else {
    const sv = await deps.scholarships.getScholarshipEdition(target.id, userId);
    if (!sv) throw new AppError("not_found", "Scholarship edition not found");
    const r = sv.edition.requirements;
    const prompt = r.essayPrompts.find((p) => p.id === (project.promptId ?? meta.promptId)) ?? (project.docType === "scholarship_essay" ? r.essayPrompts[0] : undefined);
    const docReq = r.documents.find((d) => d.type === project.docType);
    requirement = prompt
      ? { type: project.docType, required: true, wordLimit: prompt.wordLimit ?? docReq?.wordLimit, pageLimit: docReq?.pageLimit, format: docReq?.format, instructions: prompt.prompt, aiAssistance: docReq?.aiAssistance ?? "unspecified", aiAssistanceNote: docReq?.aiAssistanceNote, provenance: docReq?.provenance }
      : reqFor(project.docType, docReq);
    selectionCriteria = r.selectionCriteria.map((c) => c.criterion);
    appliedProgramEditionId = project.appliedProgramEditionId ?? sv.appliedProgramEditionId;
    programmeCorpus = [sv.scholarship.name, sv.scholarship.funder, (sv.funderMission ?? sv.scholarship.funderMission), prompt?.prompt, prompt?.evaluationEmphasis, ...selectionCriteria].filter(Boolean).join("\n");
    targetFacts = {
      name: sv.scholarship.name, university: sv.scholarship.funder, courses: [], selectionCriteria,
      guidanceQuotes: prompt?.source ? [prompt.source] : [], essayPrompt: prompt?.prompt, funderMission: (sv.funderMission ?? sv.scholarship.funderMission),
    };
    facts = { programmeName: sv.scholarship.name, universityName: sv.scholarship.funder, money: [] };
    if (appliedProgramEditionId) {
      const a = await programmeFacts(appliedProgramEditionId);
      focusAreas = [...new Set([a.program.field, ...a.program.keywords, ...(a.program.courses ?? [])])];
      programmeCorpus += "\n" + [a.program.name, a.university.name, a.program.field, ...a.program.keywords, ...(a.program.courses ?? []), a.program.editorial?.about].filter(Boolean).join("\n");
      facts = { ...facts, credits: a.program.credits, durationMonths: a.program.durationMonths, money: a.money };
    }
  }

  const matchEditionId = target.type === "program_edition" ? target.id : appliedProgramEditionId;
  const [profile, matchReasons, hits, stories, projects, files] = await Promise.all([
    deps.profiles.getProfile(userId),
    matchEditionId ? deps.matching.fitReasons(userId, matchEditionId) : Promise.resolve([] as string[]),
    deps.knowledge.search(`what universities in Sweden look for in a ${typeName}`, 4).catch(() => []),
    deps.repo.listStories(userId),
    deps.repo.listProjects(userId),
    deps.repo.listFiles(userId),
  ]);

  // knowledge: published only (search already guarantees), non-stale first, deterministic order
  const knowledge = [...hits].sort((a, b) => Number(a.stale) - Number(b.stale) || b.score - a.score || a.entryId.localeCompare(b.entryId))
    .slice(0, 3).map((h) => ({ id: h.entryId, title: h.title, snippet: h.snippet, stale: h.stale }));

  // consistency partners: CV for narrative documents, narrative document for the CV. Never other students' content (userId-scoped lists).
  const partnerTypes = project.docType === "cv" ? ["sop", "motivation_letter"] : ["cv"];
  const otherDocuments: ContextBundle["otherDocuments"] = [];
  for (const p of projects) {
    if (p.project.id === project.id || !partnerTypes.includes(p.project.docType) || !p.project.currentVersionId) continue;
    const v = await deps.repo.getVersion(p.project.currentVersionId);
    if (v) otherDocuments.push({ id: p.project.id, docType: p.project.docType, label: `${p.project.docType} (draft)`, excerpt: v.body.slice(0, 2500), flags: [], source: "project" });
  }
  for (const f of files) {
    if (!partnerTypes.includes(f.docType) || !f.extractedText || f.scan === "infected") continue;
    const s = sanitiseUntrusted(f.extractedText, 2500);
    otherDocuments.push({ id: f.id, docType: f.docType, label: f.name, excerpt: s.text, flags: s.flags, source: "upload" });
  }
  otherDocuments.sort((a, b) => a.id.localeCompare(b.id));

  const storyBank = stories.slice(0, 8).map((s) => ({ topic: s.topic, text: s.text }));
  const answers = meta.interview.answers.map((a) => `${a.question} ${a.answer}`);
  const psum = profileSummary(profile);
  const studentCorpus = [JSON.stringify(psum), ...storyBank.map((s) => `${s.topic} ${s.text}`), ...answers, ...otherDocuments.map((o) => o.excerpt)].join("\n");

  const draft: Omit<DocumentContext, "version"> = {
    target, docType: project.docType, requirement, targetFacts, appliedProgramEditionId,
    profileSummary: psum, matchReasons, knowledgeEntryIds: knowledge.map((k) => k.id),
    otherDocumentIds: otherDocuments.map((o) => o.id), storyBank,
  };
  const version = `${CONTEXT_FORMAT_VERSION}:${createHash("sha256").update(JSON.stringify({ draft, answers, k: knowledge.map((k) => k.snippet) })).digest("hex").slice(0, 12)}`;
  const context = DocumentContextSchema.parse({ ...draft, version });
  return {
    context, focusAreas, programmeCorpus, facts, knowledge, otherDocuments, studentCorpus,
    aiPolicy: { level: requirement.aiAssistance, note: requirement.aiAssistanceNote },
    wordLimit: requirement.wordLimit, pageLimit: requirement.pageLimit,
  };
}

export interface ContextInspection {
  version: string;
  sections: { id: string; title: string; items: { label: string; value: string; source?: string }[] }[];
  neverSent: string[];
  profileFieldsUsed: string[];
}

/** "What Uniplanr knows": the human-readable view of the pack, built from the same data the model sees. */
export function inspectContext(b: ContextBundle): ContextInspection {
  const c = b.context; const r = c.requirement; const tf = c.targetFacts;
  const sections: ContextInspection["sections"] = [
    { id: "target", title: c.target.type === "program_edition" ? "Programme" : "Scholarship", items: [
      { label: "Name", value: tf.name }, ...(tf.university ? [{ label: c.target.type === "program_edition" ? "University" : "Funder", value: tf.university }] : []),
      ...(tf.description ? [{ label: "About", value: tf.description }] : []), ...(tf.funderMission ? [{ label: "Funder mission", value: tf.funderMission }] : []),
      ...(b.focusAreas.length ? [{ label: "Focus areas", value: b.focusAreas.join(", ") }] : []),
    ] },
    { id: "rules", title: "Rules for this document", items: [
      ...(r.wordLimit ? [{ label: "Word limit", value: String(r.wordLimit) }] : []), ...(r.pageLimit ? [{ label: "Page limit", value: String(r.pageLimit) }] : []),
      ...(r.format ? [{ label: "Format", value: r.format }] : []), ...(r.language ? [{ label: "Language", value: r.language }] : []),
      ...(r.instructions ? [{ label: tf.essayPrompt ? "Prompt (verbatim)" : "University guidance", value: r.instructions, source: r.provenance?.source?.url }] : []),
      { label: "AI assistance", value: `${r.aiAssistance}${r.aiAssistanceNote ? `: ${r.aiAssistanceNote}` : ""}` },
    ] },
    { id: "criteria", title: "Selection criteria", items: tf.selectionCriteria.map((s) => ({ label: "Criterion", value: s })) },
    { id: "profile", title: "From your profile", items: Object.entries(c.profileSummary).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ({ label: k, value: typeof v === "string" ? v : JSON.stringify(v) })) },
    { id: "match", title: "Why this matched you", items: c.matchReasons.map((m) => ({ label: "Reason", value: m })) },
    { id: "knowledge", title: "What universities look for", items: b.knowledge.map((k) => ({ label: k.title, value: k.snippet + (k.stale ? " (verify on the official page)" : "") })) },
    { id: "other", title: "Your other documents (used for consistency)", items: b.otherDocuments.map((o) => ({ label: o.label, value: `${o.excerpt.length} characters read` })) },
    { id: "stories", title: "Your story bank (private)", items: c.storyBank.map((s) => ({ label: s.topic, value: s.text })) },
  ];
  return { version: c.version, sections: sections.filter((s) => s.items.length), neverSent: FIELDS_NEVER_SENT, profileFieldsUsed: PROFILE_FIELDS_USED };
}

export const corpusHas = (corpus: string, phrase: string) => normalise(corpus).includes(normalise(phrase));
