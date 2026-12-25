/**
 * Synthetic ports for tests, evals and `MODULE_DOCUMENTS=fake`. No network, no real data.
 * `scriptedAi` is a deterministic offline "model": it writes only from the student's answers and the programme record
 * (so it passes the integrity checks), and can be switched to `hallucinate` to prove the guards catch a bad model.
 */
import type {
  BudgetCheck, DocumentSlotResult, Entitlements, KnowledgeSearchHit, PlanKey, ProgramEditionView, StudentProfile, TaskKey,
} from "@/contracts";
import { createDocumentsService } from "./service";
import { createMemoryRepo } from "./repo";
import type { AiPort, DocumentsDeps, ObjectStorage, ScholarshipView, VirusScanner } from "./ports";
import type { PromptPayload } from "./prompts";
import { splitParagraphs, wordCount } from "./text";

export const T0 = "2026-12-22T09:00:00Z";
const reset = "2027-01-01T00:00:00Z";

export const synthUniversity = { id: "uni_nt", name: "Nordtest University", country: "SE", city: "Testholm", timeZone: "Europe/Stockholm", partnership: true, status: "active" as const };
export const synthUniversity2 = { id: "uni_vs", name: "Västra Synthetic Institute", country: "SE", city: "Fiktiv", timeZone: "Europe/Stockholm", partnership: false, status: "active" as const };

function view(over: { id: string; programId: string; name: string; uni: typeof synthUniversity; docs: ProgramEditionView["edition"]["requirements"]["documents"]; keywords: string[]; criteria: string[]; about: string }): ProgramEditionView {
  return {
    university: over.uni,
    program: { id: over.programId, slug: over.programId, universityId: over.uni.id, name: over.name, level: "master", field: "computer_science", language: "en", credits: 120, durationMonths: 24, studyPace: "full_time", keywords: over.keywords, editorial: { about: over.about }, status: "active" },
    edition: {
      id: over.id, programId: over.programId, programCode: "NT-X-27", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: "ap", status: "open", reviewStatus: "published",
      deadlines: {}, tuition: { tuitionTotal: { amountMinor: 30000000, currency: "SEK" }, applicationFee: { amountMinor: 90000, currency: "SEK" }, euFree: true },
      requirements: { languages: [], prerequisites: [], documents: over.docs, selectionCriteria: over.criteria, otherNotes: [] },
      portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "31", programCode: "NT-X-27", linkHealth: "ok" }, sources: [], needsVerification: [],
    },
  };
}
export const synthEditions: Record<string, ProgramEditionView> = {
  ed_ds: view({ id: "ed_ds", programId: "prog_ds", name: "Data Science (MSc)", uni: synthUniversity, keywords: ["machine learning", "data engineering", "statistics"], criteria: ["Academic record in computing or mathematics", "Motivation for data science studies"], about: "A two-year programme on machine learning and data engineering with a thesis project.",
    docs: [{ type: "sop", required: true, wordLimit: 300, aiAssistance: "allowed", instructions: "Describe your motivation and goals." }, { type: "cv", required: true, pageLimit: 2, aiAssistance: "allowed" }, { type: "transcript", required: true, aiAssistance: "unspecified" }] }),
  ed_restricted: view({ id: "ed_restricted", programId: "prog_rs", name: "Applied Ethics (MSc)", uni: synthUniversity, keywords: ["ethics", "policy"], criteria: ["Motivation"], about: "A programme on applied ethics.",
    docs: [{ type: "sop", required: true, wordLimit: 250, aiAssistance: "restricted", aiAssistanceNote: "AI may be used for language support only." }] }),
  ed_forbidden: view({ id: "ed_forbidden", programId: "prog_fb", name: "Creative Writing (MSc)", uni: synthUniversity2, keywords: ["writing", "narrative"], criteria: ["Originality"], about: "A programme on narrative craft.",
    docs: [{ type: "sop", required: true, wordLimit: 250, aiAssistance: "forbidden", aiAssistanceNote: "Statements must be entirely your own work." }] }),
};
export const synthScholarship: ScholarshipView = {
  scholarship: { id: "sch_si", slug: "synthetic-leaders", name: "Synthetic Leaders Scholarship", funder: "Synthetic Foundation", kind: "external" },
  funderMission: "We support future leaders who improve their communities through technology.",
  appliedProgramEditionId: "ed_ds",
  edition: {
    id: "sch_ed_2027", scholarshipId: "sch_si", cycle: 2027, reviewStatus: "published", sources: [], needsVerification: [],
    requirements: {
      applicationMode: "separate_application", eligibility: [], documents: [{ type: "cv", required: true, aiAssistance: "allowed" }],
      essayPrompts: [{ id: "p1", prompt: "Describe a time you led a project that benefited your community.", wordLimit: 200 }, { id: "p2", prompt: "How will you use your degree to serve others?", wordLimit: 150 }],
      selectionCriteria: [{ criterion: "Leadership experience" }, { criterion: "Community impact" }], deadlines: { relationToAdmission: "fixed_date" }, unknownFields: [],
    },
  },
};
export const synthProfile = (userId: string): StudentProfile => ({
  id: `prof_${userId}`, userId, anonymousId: null, version: 1, personal: { displayName: "Test Student", nationality: "NG" },
  academic: { highestDegree: { level: "bachelor", field: "computer_science", institution: "Synthetic Federal University", completionYear: 2025, expected: false }, grade: { scale: "gpa_5", value: 4.2 }, coursework: [], languageTests: [{ test: "ielts_academic", overall: 7, year: 2026, planned: false }], workExperience: "2-3" },
  preferences: { desiredDegreeType: "master", interestKeywords: ["machine learning"], desiredFields: ["computer_science"], studyEnvironments: [] }, updatedAt: T0,
});

export function fakeEntitlements(userId: string, plan: PlanKey, used = 0): Entitlements {
  const premium = plan === "premium"; const pro = plan !== "free";
  const limit = premium ? null : pro ? 3 : 1;
  return {
    userId, plan, periodEndsAt: null, aiAccessMode: "limited", features: { scholarshipMatching: pro, aiDocuments: true, advisor: premium, documentReview: premium },
    aiBudget: { limitMicroUsd: 1_000_000, usedMicroUsd: 0, remainingMicroUsd: 1_000_000, resetsAt: reset, exhausted: false },
    documents: { limit, used, remaining: limit === null ? null : Math.max(0, limit - used), resetsAt: reset, revisionsPerDocument: premium ? 10 : pro ? 3 : 1 },
    channels: { email: true, inApp: true, sms: pro, smsMonthlyCap: 0, smsUsed: 0, smsResetsAt: reset },
  };
}

export class FakeBilling {
  slots = new Set<string>(); budgetOk = true;
  constructor(public plan: PlanKey = "pro", public extraUsed = 0) {}
  private key = (i: { userId: string; target: { type: string; id: string }; docType: string }) => `${i.userId}|${i.target.type}:${i.target.id}|${i.docType}`;
  async getEntitlements(userId: string) { return fakeEntitlements(userId, this.plan, this.slots.size + this.extraUsed); }
  async consumeDocumentSlot(i: { userId: string; target: { type: string; id: string }; docType: string }): Promise<DocumentSlotResult> {
    const k = this.key(i); const e = fakeEntitlements(i.userId, this.plan, this.slots.size + this.extraUsed);
    if (this.slots.has(k)) return { ok: true, alreadyConsumed: true, remaining: e.documents.remaining };
    if (e.documents.remaining !== null && e.documents.remaining <= 0) return { ok: false, alreadyConsumed: false, remaining: 0, reason: "limit_reached" };
    this.slots.add(k);
    return { ok: true, alreadyConsumed: false, remaining: e.documents.remaining === null ? null : e.documents.remaining - 1 };
  }
  async checkBudget(): Promise<BudgetCheck> { return this.budgetOk ? { allowed: true, degrade: false, upgradeOffer: null } : { allowed: false, degrade: true, upgradeOffer: { requiredPlan: "pro", message: "Upgrade for more AI." } }; }
}

export class MemoryStorage implements ObjectStorage {
  objects = new Map<string, Uint8Array>();
  /** Off by default: the upload URL below is a placeholder no browser can use. Tests that exercise the direct flow switch it on. */
  supportsDirectUpload = false;
  async sizeOf(k: string) { return this.objects.get(k)?.length ?? null; }
  async put(k: string, b: Uint8Array) { this.objects.set(k, b); }
  /** How many times bytes were read back (tests assert an oversized object is dropped unread). */
  gets = 0;
  async get(k: string) { this.gets++; return this.objects.get(k) ?? null; }
  async delete(k: string) { this.objects.delete(k); }
  async signedDownloadUrl(k: string, o: { ttlSeconds: number; filename: string }) { return `https://storage.test/${encodeURIComponent(k)}?ttl=${o.ttlSeconds}&name=${encodeURIComponent(o.filename)}`; }
  async signedUploadUrl(k: string, o: { ttlSeconds: number; maxBytes: number }) { return `https://storage.test/upload/${encodeURIComponent(k)}?ttl=${o.ttlSeconds}&max=${o.maxBytes}`; }
}
export const cleanScanner: VirusScanner = { async scan(b) { return new TextDecoder().decode(b.slice(0, 200)).includes("EICAR") ? "infected" : "clean"; } };

export interface ScriptedAiOptions { hallucinate?: boolean; overshoot?: boolean; failCalls?: boolean }
export function scriptedAi(opts: ScriptedAiOptions = {}): AiPort & { calls: { task: TaskKey; input: unknown }[]; opts: ScriptedAiOptions } {
  const calls: { task: TaskKey; input: unknown }[] = [];
  const self = {
    calls, opts,
    async run<T>(task: TaskKey, input: unknown): Promise<{ output: T }> {
      calls.push({ task, input });
      if (self.opts.failCalls) throw new Error("provider down");
      const p = input as PromptPayload & { text?: string; body?: string; criteria?: string[] };
      switch (task) {
        case "doc.interview": return { output: { questions: ["What first drew you to this field?", "Describe your most relevant project and its result.", "Why this programme in particular?", "What do you want to do after graduating?"] } as T };
        case "doc.draft": return { output: draft(p, self.opts) as T };
        case "doc.revise": return { output: revise(p, self.opts) as T };
        case "doc.check": return { output: { criteria: (p.criteria ?? []).map((c) => ({ criterion: c, addressed: true })) } as T };
        case "transcript.parse": {
          const items: { path: string; value: unknown; quote?: string }[] = [];
          const m = /Degree:\s*(.+)/.exec(p.text ?? ""); if (m) items.push({ path: "academic.highestDegree.institution", value: m[1]!.trim(), quote: m[0] });
          return { output: { items } as T };
        }
        default: return { output: {} as T };
      }
    },
  };
  return self;
}
function draft(p: PromptPayload, o: ScriptedAiOptions) {
  const b = p.bundle; const t = b.context.targetFacts;
  const paras: string[] = [];
  const cites: string[] = [];
  const answers = p.answers.filter((a) => a.answer.trim());
  paras.push(answers[0] ? answers[0].answer : "[Describe what drew you to this field]");
  if (answers[1]) paras.push(answers[1].answer); else paras.push("[Add your most relevant project and its result]");
  const focus = b.focusAreas.find((f) => f.includes(" ")) ?? b.focusAreas[0];
  if (focus) { paras.push(`I am applying to ${t.name} because its focus on ${focus} matches my goals.`); cites.push(focus); }
  if (t.essayPrompt) paras.push(`This responds to the prompt: ${t.essayPrompt}`);
  for (const a of answers.slice(2)) paras.push(a.answer);
  if (o.hallucinate) {
    paras.push("I earned a 3.97 GPA and published 7 papers at the University of Atlantis.");
    paras.push('The "Quantum Basket Weaving" course and the 90 ECTS structure of the programme excite me.');
    cites.push("Quantum Basket Weaving");
    paras.push("I would also welcome Professor Zed Nowhere as my supervisor.");
  }
  let body = paras.join("\n\n");
  if (o.overshoot) body += "\n\n" + Array.from({ length: 800 }, () => "word").join(" ") + ".";
  const words = body.split(/\s+/); const cap = p.wordTarget;
  if (!o.overshoot && words.length > cap) body = trimWords(body, cap);
  return { body, citations: cites };
}
function trimWords(body: string, cap: number) { let out = ""; for (const para of splitParagraphs(body)) { if (wordCount(out + para) > cap) break; out += (out ? "\n\n" : "") + para; } return out || body.split(/\s+/).slice(0, cap).join(" "); }
function revise(p: PromptPayload, o: ScriptedAiOptions) {
  const target = (p.paragraph?.text ?? p.currentBody ?? "").trim();
  if (o.overshoot && !/Shorten/i.test(p.instruction ?? "")) return { body: target + "\n\n" + Array.from({ length: 800 }, () => "word").join(" ") + ".", citations: [] };
  const shorten = /shorten|shorter|concise/i.test(p.instruction ?? "");
  const text = shorten ? trimWords(target, Math.max(10, Math.floor(wordCount(target) * 0.7))) : target.replace(/\bvery\s+/g, "");
  return { body: text, citations: [] };
}

export interface TestKit { deps: DocumentsDeps; ai: ReturnType<typeof scriptedAi>; billing: FakeBilling; storage: MemoryStorage; clock: { t: string }; api: ReturnType<typeof createDocumentsService>; updates: unknown[]; marked: string[] }

export function createTestKit(opts: { plan?: PlanKey; ai?: ScriptedAiOptions; knowledge?: KnowledgeSearchHit[]; assigned?: [string, string][] } = {}): TestKit {
  const clock = { t: T0 }; let n = 0; const updates: unknown[] = []; const marked: string[] = [];
  const billing = new FakeBilling(opts.plan ?? "pro"); const storage = new MemoryStorage(); const ai = scriptedAi(opts.ai);
  const assigned = new Set((opts.assigned ?? [["user_1", "adv_1"]]).map((x) => x.join("|")));
  const deps: DocumentsDeps = {
    repo: createMemoryRepo(), storage, scanner: cleanScanner, billing, ai,
    catalog: { async getEdition(id) { return synthEditions[id] ?? null; }, async listKnownNames() { return { universities: ["Nordtest University", "Västra Synthetic Institute", "Uppsala University"], programmes: Object.values(synthEditions).map((v) => v.program.name) }; } },
    scholarships: { async getScholarshipEdition(id) { return id === "sch_ed_2027" ? synthScholarship : null; } },
    profiles: { async getProfile(u) { return synthProfile(u); }, async updateProfile(_u, patch) { updates.push(patch); } },
    matching: { async fitReasons() { return ["Your computer science degree fits this field", "You are interested in machine learning"]; } },
    knowledge: { async search() { return opts.knowledge ?? [{ entryId: "kb_sop", title: "What admissions teams look for in a SOP", snippet: "Specific motivation, evidence of preparation and clear goals.", score: 1, sourceUrl: "https://example.test/sop", lastVerified: T0, stale: false }]; } },
    advisors: { async isAssigned(s, a) { return assigned.has(`${s}|${a}`); } },
    guides: { async markDocumentReady(u, t, d) { marked.push(`${u}|${t.type}:${t.id}|${d}`); } },
    now: () => clock.t, newId: (p) => `${p}_${++n}`,
  };
  return { deps, ai, billing, storage, clock, api: createDocumentsService(deps), updates, marked };
}
