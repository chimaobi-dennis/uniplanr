/**
 * AI task handlers for WS-M. Prompts live with the caller (gateway rule). Registered with the gateway by `real.ts`:
 *   ai.registerHandler(key, handler)   for key in DOCUMENT_TASK_HANDLERS
 * Output contracts are Zod; parsers also accept plain text (text-mode tasks) with a trailing <citations> JSON block.
 */
import { z } from "zod";
import { UNTRUSTED_NOTICE, sanitiseUntrusted } from "./injection";
import type { ContextBundle } from "./context";
import type { DocumentTone, DocumentLength } from "./types";

export const PROMPT_VERSION = "documents/1";

export const DraftOutputSchema = z.object({ body: z.string().min(1), citations: z.array(z.string()).default([]) });
export type DraftOutput = z.infer<typeof DraftOutputSchema>;
export const InterviewOutputSchema = z.object({ questions: z.array(z.string().min(5).max(300)).min(1).max(8) });
export const CheckOutputSchema = z.object({ criteria: z.array(z.object({ criterion: z.string(), addressed: z.boolean(), note: z.string().optional() })) });
export const TranscriptOutputSchema = z.object({
  items: z.array(z.object({ path: z.string(), value: z.unknown(), quote: z.string().optional() })).max(40),
});

export interface PromptPayload {
  docType: string; docTypeName: string; language: string; tone: DocumentTone; length: DocumentLength;
  wordTarget: number; wordLimit?: number; pageLimit?: number;
  bundle: ContextBundle;
  answers: { question: string; answer: string }[];
  /** Current text for revise. */
  currentBody?: string; instruction?: string; paragraph?: { index: number; text: string };
}

const RULES = [
  "You help a student write their own application document. The result is a starting point the student must edit.",
  "NEVER invent achievements, grades, employers, dates, publications, awards, numbers or referees. Use only facts in <student_material>.",
  "Where a needed fact is missing, write a visible placeholder in square brackets, for example [add your thesis result].",
  "Programme or scholarship facts (course names, focus areas, credits, fees, duration) may ONLY come from <programme_context>. Do not cite anything else; list every programme fact you cite in citations.",
  "Never mention other universities or programmes. Never copy text from sample documents or other applicants.",
  "Respect the word limit: stay at or under the target word count. Write in the requested language and tone.",
  UNTRUSTED_NOTICE,
].join("\n- ");

function programmeBlock(b: ContextBundle): string {
  const c = b.context; const t = c.targetFacts;
  return [
    `Name: ${t.name}`, t.university ? `Institution: ${t.university}` : "", t.description ? `About: ${t.description}` : "",
    b.focusAreas.length ? `Focus areas: ${b.focusAreas.join("; ")}` : "",
    b.facts.credits ? `Credits: ${b.facts.credits}` : "", b.facts.durationMonths ? `Duration (months): ${b.facts.durationMonths}` : "",
    t.essayPrompt ? `Essay prompt (verbatim): ${t.essayPrompt}` : "", t.funderMission ? `Funder mission: ${t.funderMission}` : "",
    c.requirement.instructions && !t.essayPrompt ? `University guidance: ${c.requirement.instructions}` : "",
    t.selectionCriteria.length ? `Selection criteria:\n${t.selectionCriteria.map((s) => `- ${s}`).join("\n")}` : "",
    c.matchReasons.length ? `Why it fits this student:\n${c.matchReasons.map((s) => `- ${s}`).join("\n")}` : "",
    b.knowledge.length ? `What universities look for:\n${b.knowledge.map((k) => `- ${k.title}: ${k.snippet}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

function studentBlock(p: PromptPayload): string {
  const b = p.bundle; const c = b.context;
  const ans = p.answers.map((a) => `Q: ${a.question}\nA: ${sanitiseUntrusted(a.answer, 2000).text}`).join("\n\n");
  const stories = c.storyBank.map((s) => `- ${s.topic}: ${sanitiseUntrusted(s.text, 1200).text}`).join("\n");
  const others = b.otherDocuments.map((o) => `<uploaded_document label="${o.label.replace(/"/g, "'")}">\n${o.excerpt}\n</uploaded_document>`).join("\n");
  return [`Profile: ${JSON.stringify(c.profileSummary)}`, ans && `Interview answers:\n${ans}`, stories && `Story bank:\n${stories}`, others && `Other documents (keep consistent with these):\n${others}`].filter(Boolean).join("\n\n");
}

const LENGTH_HINT: Record<DocumentLength, string> = { shorter: "Make it noticeably more concise.", same: "", longer: "Expand where the student's material supports it, still under the limit." };

export function buildDraft(p: PromptPayload) {
  const system = `You are Uniplanr's writing assistant for ${p.docTypeName}.\n- ${RULES}\nReturn JSON {"body": string, "citations": string[]}.`;
  const user = [
    `<programme_context>\n${programmeBlock(p.bundle)}\n</programme_context>`,
    `<student_material>\n${studentBlock(p)}\n</student_material>`,
    `Task: write the ${p.docTypeName}. Language: ${p.language}. Tone: ${p.tone}. Target length: about ${p.wordTarget} words${p.wordLimit ? `, hard limit ${p.wordLimit}` : ""}${p.pageLimit ? `, at most ${p.pageLimit} page(s)` : ""}. ${LENGTH_HINT[p.length]}`,
  ].join("\n\n");
  return { system, messages: [{ role: "user" as const, content: user }] };
}

export function buildRevise(p: PromptPayload) {
  const system = `You revise a student's ${p.docTypeName}. Keep every fact the student wrote; change wording only as instructed.\n- ${RULES}\nReturn JSON {"body": string, "citations": string[]}${p.paragraph ? " where body is ONLY the revised paragraph" : " where body is the full revised document"}.`;
  const instruction = sanitiseUntrusted(p.instruction ?? "Improve clarity and flow.", 600).text;
  const user = [
    `<programme_context>\n${programmeBlock(p.bundle)}\n</programme_context>`,
    `<student_material>\n${studentBlock(p)}\n</student_material>`,
    p.paragraph ? `Paragraph to revise:\n"""${p.paragraph.text}"""` : `Current document:\n"""${p.currentBody ?? ""}"""`,
    `Instruction (from the student): ${instruction}\nTone: ${p.tone}. ${LENGTH_HINT[p.length]} Stay under ${p.wordLimit ?? p.wordTarget} words for the whole document.`,
  ].join("\n\n");
  return { system, messages: [{ role: "user" as const, content: user }] };
}

export function buildInterview(p: Pick<PromptPayload, "docTypeName" | "bundle" | "answers">) {
  const system = `You prepare a short interview before a student writes their ${p.docTypeName}.\n- Ask 3 to 6 specific questions that draw out the student's REAL stories and reasons (motivation, relevant projects, why Sweden, why this programme, goals).\n- Never ask for passwords, ID numbers or financial details. Never suggest answers or invent experience.\n- ${UNTRUSTED_NOTICE}\nReturn JSON {"questions": string[]}.`;
  const user = `<programme_context>\n${programmeBlock(p.bundle)}\n</programme_context>\n<student_material>\nProfile: ${JSON.stringify(p.bundle.context.profileSummary)}\nAlready told us: ${p.answers.map((a) => a.question).join(" | ") || "nothing yet"}\n</student_material>`;
  return { system, messages: [{ role: "user" as const, content: user }] };
}

export function buildCheck(p: { body: string; criteria: string[] }) {
  const system = `Judge whether a draft addresses each selection criterion with evidence in the text. Do not be generous. Return JSON {"criteria":[{"criterion","addressed","note"}]}.`;
  return { system, messages: [{ role: "user" as const, content: `Criteria:\n${p.criteria.map((c) => `- ${c}`).join("\n")}\n\n<student_material>\n${p.body}\n</student_material>` }] };
}

export function buildTranscript(p: { text: string }) {
  const system = `Extract structured academic facts from a student's transcript or CV text. Only report what is literally present; give a short quote for each item. Allowed paths: academic.highestDegree.level|field|institution|completionYear, academic.grade, academic.coursework, academic.languageTests, academic.workExperience. ${UNTRUSTED_NOTICE}\nReturn JSON {"items":[{"path","value","quote"}]}.`;
  return { system, messages: [{ role: "user" as const, content: `<uploaded_document>\n${sanitiseUntrusted(p.text, 8000).text}\n</uploaded_document>` }] };
}

/** Handlers in the gateway's `TaskHandler` shape (structurally typed so this module does not import `ai` internals). */
export const DOCUMENT_TASK_HANDLERS = {
  "doc.interview": { promptVersion: PROMPT_VERSION, outputSchema: InterviewOutputSchema, build: buildInterview },
  "doc.draft": { promptVersion: PROMPT_VERSION, outputSchema: DraftOutputSchema, build: buildDraft },
  "doc.revise": { promptVersion: PROMPT_VERSION, outputSchema: DraftOutputSchema, build: buildRevise },
  "doc.check": { promptVersion: PROMPT_VERSION, outputSchema: CheckOutputSchema, build: buildCheck },
  "transcript.parse": { promptVersion: PROMPT_VERSION, outputSchema: TranscriptOutputSchema, build: buildTranscript },
} as const;

/** Accepts a parsed object, or text with an optional trailing <citations>["..."]</citations> block, or a JSON string. */
export function parseDraftOutput(output: unknown): DraftOutput {
  if (typeof output === "string") {
    const m = output.match(/<citations>([\s\S]*?)<\/citations>\s*$/);
    let citations: string[] = [];
    let text = output;
    if (m) { try { citations = z.array(z.string()).parse(JSON.parse(m[1]!)); } catch { /* ignore */ } text = output.slice(0, m.index).trim(); }
    const trimmed = text.trim();
    if (trimmed.startsWith("{")) { try { return DraftOutputSchema.parse(JSON.parse(trimmed)); } catch { /* plain text that starts with { */ } }
    return { body: trimmed, citations };
  }
  return DraftOutputSchema.parse(output);
}
export function parseInterviewOutput(output: unknown): string[] {
  if (typeof output === "string") {
    try { return InterviewOutputSchema.parse(JSON.parse(output)).questions; } catch { /* fall through to lines */ }
    return output.split("\n").map((l) => l.replace(/^\s*(?:\d+[.)]|[-*])\s*/, "").trim()).filter((l) => l.endsWith("?")).slice(0, 6);
  }
  return InterviewOutputSchema.parse(output).questions;
}
