import { z } from "zod";
import { EscalateOutput, ExtractOutput } from "./extraction";
import { ScholarshipRequirements } from "./types";

export const PROMPT_VERSION = "ingest-v1";

const RULES = `Rules: return ONLY the JSON object. Every non-null value needs a short verbatim "quote" from the page. If a value is not stated, set value null, status "unknown", confidence 0. Never guess. Deadlines are ISO instants with the institution's IANA time zone. Money in the page's currency.`;

const page = (i: { pageText: string; url: string }) => `Source URL: ${i.url}\n\n---\n${i.pageText.slice(0, 60000)}`;

const ExtractIn = z.object({ pageText: z.string(), url: z.string(), programCode: z.string().optional() });
const EscalateIn = z.object({ pageText: z.string(), url: z.string(), fields: z.array(z.string()) });
const MatchIn = z.object({ listing: z.unknown(), candidate: z.unknown() });
const MatchOut = z.object({
  verdict: z.enum(["same", "different", "unsure"]), confidence: z.number().min(0).max(1), reasons: z.array(z.string()),
  evidence: z.array(z.object({ field: z.string(), quote: z.string() })),
});
const SummIn = z.object({ diffs: z.array(z.unknown()), anomalies: z.array(z.unknown()).optional() });
const SummOut = z.object({ summary: z.string() });
const SiIn = z.object({ lines: z.array(z.object({ page: z.number().nullable(), text: z.string() })) });
const SiOut = z.object({
  rows: z.array(z.object({ university: z.string(), programName: z.string(), programCode: z.string().nullable(), credits: z.number().nullable(), notes: z.string().nullable(), page: z.number().nullable() })),
});
const ReqIn = z.object({ sources: z.array(z.object({ url: z.string(), text: z.string(), kind: z.string() })) });

type Handler = { promptVersion: string; inputSchema?: z.ZodType; outputSchema: z.ZodType; build: (i: never) => { system?: string; messages: { role: "user"; content: string }[] } };

export const INGESTION_HANDLERS: Record<string, Handler> = {
  "ingest.extract": {
    promptVersion: PROMPT_VERSION, inputSchema: ExtractIn, outputSchema: ExtractOutput,
    build: ((i: z.infer<typeof ExtractIn>) => ({
      system: `You extract Swedish university programme facts. ${RULES} Facts lane: {facts: {credits, durationMonths, degreeLevel, acceptedFields, minGrade, languageTests, prerequisiteCredits, workExperienceMonths, tuitionCurrency, tuitionTotal, tuitionFirstInstalment, applicationFee, deadlines, lateApplication, startDate, endDate, selectionCriteria, documents}, scholarshipsFound, applicationSteps, notes, editorial}. Editorial copy is separate marketing text and must not contain facts used for eligibility.`,
      messages: [{ role: "user", content: page(i) }],
    })) as never,
  },
  "ingest.escalate": {
    promptVersion: PROMPT_VERSION, inputSchema: EscalateIn, outputSchema: EscalateOutput,
    build: ((i: z.infer<typeof EscalateIn>) => ({
      system: `Re-read the page carefully and re-extract ONLY these fields: ${i.fields.join(", ")}. ${RULES} Return {facts: {...only those fields}}.`,
      messages: [{ role: "user", content: page(i) }],
    })) as never,
  },
  "ingest.match": {
    promptVersion: PROMPT_VERSION, inputSchema: MatchIn, outputSchema: MatchOut,
    build: ((i: z.infer<typeof MatchIn>) => ({
      system: "Decide whether a new admissions-portal listing is the same programme as an existing catalogue programme (a renamed or re-coded edition), different, or unsure. Cite compared evidence. Return {verdict, confidence, reasons, evidence:[{field, quote}]}.",
      messages: [{ role: "user", content: JSON.stringify(i) }],
    })) as never,
  },
  "ingest.summarize_diff": {
    promptVersion: PROMPT_VERSION, inputSchema: SummIn, outputSchema: SummOut,
    build: ((i: z.infer<typeof SummIn>) => ({
      system: 'Write one short line summarising the programme changes (for example "deadline +1 year, fee +8%"). Do not invent changes. Return {summary}.',
      messages: [{ role: "user", content: JSON.stringify(i) }],
    })) as never,
  },
  "scholarship.extract": {
    promptVersion: PROMPT_VERSION, inputSchema: SiIn, outputSchema: SiOut,
    build: ((i: z.infer<typeof SiIn>) => ({
      system: "These lines come from a table of SI-eligible programmes that a parser could not read. Extract rows {university, programName, programCode|null, credits|null, notes|null, page|null}. Skip lines that are not table rows. Never invent a code.",
      messages: [{ role: "user", content: JSON.stringify(i) }],
    })) as never,
  },
  "scholarship.extract_requirements": {
    promptVersion: PROMPT_VERSION, inputSchema: ReqIn, outputSchema: ScholarshipRequirements,
    build: ((i: z.infer<typeof ReqIn>) => ({
      system: `Extract typed scholarship application requirements. ${RULES} Essay prompts verbatim with limits. Unknown fields stay unknown.`,
      messages: [{ role: "user", content: i.sources.map((s) => `## ${s.kind} ${s.url}\n${s.text.slice(0, 30000)}`).join("\n\n") }],
    })) as never,
  },
};

/** Register once at module configuration. `register` is `ai.registerHandler` from src/modules/ai. */
export function registerIngestionHandlers(register: (task: string, handler: never) => void): void {
  for (const [task, h] of Object.entries(INGESTION_HANDLERS)) register(task, h as never);
}
