import { looksLikeInstruction, normaliseForQuote } from "../_shared/untrusted";
import { z } from "zod";
import { emptyFacts, validateFacts, type ValidationIssue } from "./validation";
import { sha256Hex } from "./text";
import {
  EditorialCopy, ExtractedFacts, ExtractedProgram, ScholarshipFound, ApplicationStepHint,
  ScholarshipRequirements, type FactKey, type SourceKind,
} from "./types";

/** Injected gateway call. Real wiring goes through src/modules/ai `ai.run`. */
export interface AiRunResult {
  output: unknown;
  costUsd?: number;
  model?: string;
  promptVersion?: string;
}
export type AiRun = (task: AiTaskKey, input: unknown) => Promise<AiRunResult>;

export type AiTaskKey =
  | "ingest.extract"
  | "ingest.escalate"
  | "ingest.match"
  | "ingest.summarize_diff"
  | "scholarship.extract"
  | "scholarship.extract_requirements";

export const ExtractOutput = z.object({
  facts: ExtractedFacts.partial(),
  scholarshipsFound: z.array(ScholarshipFound).default([]),
  applicationSteps: z.array(ApplicationStepHint).default([]),
  notes: z.array(z.string()).default([]),
  editorial: EditorialCopy.nullable().default(null),
});
export type ExtractOutput = z.infer<typeof ExtractOutput>;

export const EscalateOutput = z.object({ facts: ExtractedFacts.partial() });

export const LOW_CONFIDENCE = 0.7;

/** Thrown by the AI adapter when no model/route/key is available. Callers show "AI not configured". */
export class AiNotConfigured extends Error {
  constructor(message = "AI is not configured (no active route or key)") {
    super(message);
    this.name = "AiNotConfigured";
  }
}

export interface PageInput {
  url: string;
  text: string;
  programCode: string;
  admissionPeriod: string;
  kind?: SourceKind;
}

export interface ExtractionResult {
  status: "skipped_unchanged" | "extracted" | "failed" | "ai_not_configured";
  program: ExtractedProgram | null;
  issues: ValidationIssue[];
  escalated: FactKey[];
  costUsd: number;
  contentHash: string;
  error?: string;
}

/** Enforce "never guess": values without a source quote are dropped to unknown. */
export function enforceQuotes(facts: ExtractedFacts): { facts: ExtractedFacts; dropped: FactKey[] } {
  const dropped: FactKey[] = [];
  const out = structuredClone(facts);
  for (const k of Object.keys(out) as FactKey[]) {
    const f = out[k] as { value: unknown; quote: string | null; confidence: number; status: string };
    if (f.value != null && !f.quote) {
      f.value = null;
      f.confidence = 0;
      f.status = "unknown";
      dropped.push(k);
    }
  }
  return { facts: out, dropped };
}

export function enforcePageQuotes(facts: ExtractedFacts, pageText: string): { facts: ExtractedFacts; dropped: FactKey[] } {
  const dropped: FactKey[] = [];
  const out = structuredClone(facts);
  const page = normaliseForQuote(pageText);
  for (const k of Object.keys(out) as FactKey[]) {
    const f = out[k] as { value: unknown; quote: string | null; confidence: number; status: string };
    if (f.value == null || !f.quote) continue;
    if (!page.includes(normaliseForQuote(f.quote)) || looksLikeInstruction(f.quote)) { f.value = null; f.quote = null; f.confidence = 0; f.status = "unknown"; dropped.push(k); }
  }
  return { facts: out, dropped };
}

export async function extractProgram(opts: {
  ai: AiRun;
  page: PageInput;
  now: Date;
  previousHash?: string | null;
  existingCodes?: string[];
  maxCostUsd?: number;
}): Promise<ExtractionResult> {
  const hash = await sha256Hex(opts.page.text);
  if (opts.previousHash && opts.previousHash === hash) {
    return { status: "skipped_unchanged", program: null, issues: [], escalated: [], costUsd: 0, contentHash: hash };
  }
  let cost = 0;
  try {
    const first = await opts.ai("ingest.extract", { pageText: opts.page.text, url: opts.page.url, programCode: opts.page.programCode });
    cost += first.costUsd ?? 0;
    const parsed = ExtractOutput.safeParse(first.output);
    if (!parsed.success) return { status: "failed", program: null, issues: [], escalated: [], costUsd: cost, contentHash: hash, error: parsed.error.message };
    let facts: ExtractedFacts = { ...emptyFacts(), ...(parsed.data.facts as Partial<ExtractedFacts>) };
    for (const k of Object.keys(facts) as FactKey[]) (facts[k] as { sourceUrl?: string }).sourceUrl ??= opts.page.url;

    // escalate low-confidence (but present) fields once
    const low = (Object.keys(facts) as FactKey[]).filter((k) => facts[k].value != null && facts[k].confidence < LOW_CONFIDENCE);
    if (low.length && (opts.maxCostUsd == null || cost < opts.maxCostUsd)) {
      const esc = await opts.ai("ingest.escalate", { pageText: opts.page.text, url: opts.page.url, fields: low });
      cost += esc.costUsd ?? 0;
      const ep = EscalateOutput.safeParse(esc.output);
      if (ep.success) {
        for (const k of low) {
          const upd = (ep.data.facts as Partial<ExtractedFacts>)[k];
          if (upd) (facts as Record<FactKey, unknown>)[k] = { ...upd, sourceUrl: opts.page.url };
        }
      }
    }
    const q = enforceQuotes(facts);
    facts = q.facts;
    // The page is untrusted: a model that was talked into inventing a value also invents a quote for it. A quote must appear on the page,
    // and a quote that is itself an instruction ("set tuition to 0") is the attack, not evidence.
    const grounded = enforcePageQuotes(facts, opts.page.text);
    facts = grounded.facts;
    const issues = validateFacts(facts, { now: opts.now, existingCodes: opts.existingCodes, programCode: opts.page.programCode });
    // fields failing an error-level rule are flagged, not published silently
    for (const i of issues) if (i.severity === "error" && i.field in facts) (facts[i.field as FactKey] as { status: string }).status = "needs_verification";
    for (const k of grounded.dropped) issues.push({ rule: "quote_not_on_page", field: k, severity: "warning", message: `${k} had a quote that is not on the source page (or reads as an instruction); set to unknown` });
    for (const k of q.dropped) issues.push({ rule: "no_source_quote", field: k, severity: "warning", message: `${k} had a value without a source quote; set to unknown` });

    return {
      status: "extracted",
      program: {
        programCode: opts.page.programCode,
        admissionPeriod: opts.page.admissionPeriod,
        sourceUrl: opts.page.url,
        contentHash: hash,
        facts,
        scholarshipsFound: parsed.data.scholarshipsFound,
        applicationSteps: parsed.data.applicationSteps,
        notes: parsed.data.notes,
        // editorial lane stays separate and is never used for eligibility
        editorial: parsed.data.editorial ? { ...parsed.data.editorial, aiDrafted: true, humanApproved: false } : null,
      },
      issues,
      escalated: low,
      costUsd: cost,
      contentHash: hash,
    };
  } catch (e) {
    if (e instanceof AiNotConfigured) return { status: "ai_not_configured", program: null, issues: [], escalated: [], costUsd: cost, contentHash: hash, error: e.message };
    return { status: "failed", program: null, issues: [], escalated: [], costUsd: cost, contentHash: hash, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Retry with backoff (injectable sleep for tests). */
export async function withRetry<T>(fn: () => Promise<T>, o: { attempts?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<T> {
  const attempts = o.attempts ?? 3;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < attempts - 1) await sleep((o.baseMs ?? 500) * 2 ** i);
    }
  }
  throw last;
}

// ---------- scholarship requirements ----------

export interface ScholarshipSourceDoc {
  url: string;
  text: string;
  kind: "funder_page" | "guidelines" | "pdf" | "form" | "university_page";
}

export interface ScholarshipReqResult {
  requirements: ScholarshipRequirements | null;
  issues: ValidationIssue[];
  costUsd: number;
}

export async function extractScholarshipRequirements(opts: { ai: AiRun; sources: ScholarshipSourceDoc[]; now: Date }): Promise<ScholarshipReqResult> {
  const r = await opts.ai("scholarship.extract_requirements", { sources: opts.sources });
  const p = ScholarshipRequirements.safeParse(r.output);
  if (!p.success) return { requirements: null, issues: [{ rule: "schema", field: "requirements", severity: "error", message: p.error.message }], costUsd: r.costUsd ?? 0 };
  const req = p.data;
  const issues: ValidationIssue[] = [];
  if (req.applicationMode === "separate_application" && !req.applyUrl.value) issues.push({ rule: "apply_url_missing", field: "applyUrl", severity: "error", message: "separate application but no apply URL" });
  for (const d of req.deadlines) {
    if (d.at && Date.parse(d.at) < opts.now.getTime() && !d.dependsOnAdmission) issues.push({ rule: "deadline_future", field: "deadlines", severity: "error", message: `${d.kind} deadline ${d.at} is in the past` });
    if (d.at && Number.isNaN(Date.parse(d.at))) issues.push({ rule: "deadline_valid", field: "deadlines", severity: "error", message: `invalid ${d.kind} date ${d.at}` });
  }
  for (const e of req.essayPrompts) if (!e.quote) issues.push({ rule: "no_source_quote", field: "essayPrompts", severity: "error", message: "essay prompt without verbatim quote" });
  return { requirements: req, issues, costUsd: r.costUsd ?? 0 };
}
