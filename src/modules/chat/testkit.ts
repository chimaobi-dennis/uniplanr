import type { Actor, DocumentProject, Entitlements, Guide, KnowledgeSearchHit, PlanKey, ProfilePatch, ProgramEditionView, StudentProfile } from "@/contracts";
import { freeEntitlements } from "./profile-helpers";
import type { AccountsPort, BillingPort, CatalogPort, DocumentsPort, GuidesPort, KnowledgePort, MatchingPort, NotificationsPort } from "./ports";

/** In-memory neighbour stubs for chat's own tests and evals. Deterministic, no network, synthetic data only. */
const T = "2026-12-22T09:00:00Z";
const dl = { at: "2027-01-15T23:59:00+01:00", timeZone: "Europe/Stockholm" };

export const EDITIONS: ProgramEditionView[] = [
  { edition: { id: "ed_ds_ht2027", programId: "prog_ds", programCode: "NT-DS-27", academicYear: 2027, intakeTerm: "autumn", status: "open", deadlines: { application: dl }, tuition: { euFree: false }, needsVerification: [], portal: { programCode: "NT-DS-27" } }, program: { id: "prog_ds", slug: "data-science-msc", name: "Data Science (MSc)", field: "computer_science", language: "en", credits: 120 }, university: { id: "uni_nordtest", name: "Nordtest University", city: "Testholm", country: "SE", timeZone: "Europe/Stockholm" } },
  { edition: { id: "ed_sd_ht2027", programId: "prog_sd", programCode: "VS-SD-27", academicYear: 2027, intakeTerm: "autumn", status: "open", deadlines: { application: dl }, tuition: { euFree: false }, needsVerification: ["tuition"], portal: { programCode: "VS-SD-27" } }, program: { id: "prog_sd", slug: "sustainable-design-msc", name: "Sustainable Design (MSc)", field: "design", language: "en", credits: 120 }, university: { id: "uni_vastra", name: "Västra Synthetic Institute", city: "Fiktiv", country: "SE", timeZone: "Europe/Stockholm" } },
] as unknown as ProgramEditionView[];

export function richProfile(userId: string | null, anonymousId: string | null = null): StudentProfile {
  return {
    id: "prof_stub", userId, anonymousId, version: 1, personal: { nationality: "NG" },
    academic: { highestDegree: { level: "bachelor", field: "computer_science", expected: false }, grade: { scale: "gpa_4", value: 3.4 }, coursework: [], languageTests: [{ test: "ielts_academic", overall: 7, planned: false }], workExperience: "2-3" },
    preferences: { desiredDegreeType: "master", interestKeywords: ["data"], desiredFields: ["computer_science"], studyEnvironments: [] }, updatedAt: T,
  } as StudentProfile;
}
const key = (a: { userId: string | null; anonymousId: string | null }) => a.userId ?? a.anonymousId ?? "";

export function stubAccounts(): AccountsPort & { saved: ProfilePatch[]; profiles: Map<string, StudentProfile> } {
  const profiles = new Map<string, StudentProfile>([["user_1", richProfile("user_1")]]);
  const saved: ProfilePatch[] = [];
  return {
    saved, profiles,
    async getProfile(a) { return profiles.get(key(a)) ?? null; },
    async updateProfile(a, patch) {
      saved.push(patch);
      const cur = profiles.get(key(a)) ?? { ...richProfile(a.userId, a.anonymousId), academic: { coursework: [], languageTests: [] }, personal: {}, preferences: { desiredDegreeType: "master", interestKeywords: [], desiredFields: [], studyEnvironments: [] }, version: 0 } as StudentProfile;
      const next = { ...cur, version: cur.version + 1, personal: { ...cur.personal, ...patch.personal }, academic: { ...cur.academic, ...patch.academic }, preferences: { ...cur.preferences, ...patch.preferences } } as StudentProfile;
      profiles.set(key(a), next);
      return next;
    },
  };
}

export function entitlementsFor(plan: PlanKey, userId: string, spent = 0): Entitlements {
  const e = freeEntitlements(userId, new Date(T));
  const paid = plan !== "free";
  e.plan = plan;
  e.features = { scholarshipMatching: paid, aiDocuments: paid, /* the testkit free plan has its starter document switched off, the case that must still be gated */ advisor: plan === "premium", documentReview: plan === "premium" };
  e.documents = { limit: paid ? 5 : 0, used: 0, remaining: paid ? 5 : 0, resetsAt: e.documents.resetsAt, revisionsPerDocument: paid ? 3 : 0 };
  e.aiBudget = { ...e.aiBudget, usedMicroUsd: spent, remainingMicroUsd: Math.max(0, e.aiBudget.limitMicroUsd - spent), exhausted: spent >= e.aiBudget.limitMicroUsd };
  return e;
}
export function stubBilling(defaultPlan: PlanKey = "free"): BillingPort & { setPlan(p: PlanKey): void; setSpent(n: number): void } {
  let plan = defaultPlan, spent = 0;
  return {
    setPlan: (p) => { plan = p; }, setSpent: (n) => { spent = n; },
    async getEntitlements(userId) { return entitlementsFor(plan, userId, spent); },
    async checkBudget(userId, est) {
      const e = entitlementsFor(plan, userId, spent);
      const allowed = e.aiBudget.remainingMicroUsd >= est;
      return { allowed, degrade: !allowed, upgradeOffer: allowed || plan === "premium" ? null : { requiredPlan: plan === "free" ? "pro" : "premium", message: "Upgrade for a larger AI budget." } };
    },
  };
}

export const stubCatalog = (): CatalogPort => ({
  async getEdition(id) { return EDITIONS.find((v) => v.edition.id === id) ?? null; },
  async searchEditions() { return { items: EDITIONS, nextCursor: null }; },
  async buildPortalUrls(id) { return { addToBasket: `https://portal.example/add/${id}`, findOnPortal: `https://portal.example/find/${id}` }; },
});

export const stubMatching = (): MatchingPort => ({
  async matchPrograms(profile) {
    return EDITIONS.map((v, i) => ({
      programEditionId: v.edition.id, rank: i + 1, computedAt: T, whatIsMissing: i ? ["Check tuition on the official page"] : [], fitReasons: [{ kind: "field" as const, text: "Matches your field" }],
      eligibility: { programEditionId: v.edition.id, profileVersion: profile.version, verdict: i ? "likely" as const : "eligible" as const, criteria: [], engineVersion: "stub", computedAt: T },
    }));
  },
  async matchScholarships(_p, ent) { return { count: 2, full: ent.features.scholarshipMatching ? [{ scholarshipEditionId: "sch_ed_1", verdict: "likely", criteria: [] }, { scholarshipEditionId: "sch_ed_2", verdict: "unclear", criteria: [] }] : null }; },
});

export function stubGuides(): GuidesPort {
  const guides = new Map<string, Guide>();
  return {
    async createGuide(profile, editionIds) {
      const g = { id: "guide_1", userId: profile.userId, anonymousId: profile.anonymousId, profileVersion: profile.version, programs: editionIds.map((id, i) => ({ programEditionId: id, rank: i + 1, outcome: "pending", accepted: false })), scholarshipEditionIds: [], tracks: [], timeZone: "Europe/Stockholm", createdAt: T, updatedAt: T,
        steps: [{ id: "step_1", guideId: "guide_1", title: "Create your account on the university portal", trackKey: "admission", status: "current", due: dl, blocks: [{ type: "richText", markdown: "Create an account on universityadmissions.se." }], answers: {}, order: 1 }, { id: "step_2", guideId: "guide_1", title: "Upload documents", trackKey: "admission", status: "pending", due: dl, blocks: [], answers: {}, order: 2 }] } as unknown as Guide;
      guides.set(key(profile), g); return g;
    },
    async getGuide(a) { return guides.get(key(a)) ?? null; },
    async completeStep(guideId, stepId) { const g = [...guides.values()].find((x) => x.id === guideId)!; g.steps = g.steps.map((s) => (s.id === stepId ? { ...s, status: "completed" } : s)); return g; },
    async computeDeadlines(guideId) { return [...guides.values()].find((x) => x.id === guideId)!.steps.map((s) => ({ stepId: s.id, due: s.due! })); },
  };
}

export const stubKnowledge = (hits: KnowledgeSearchHit[] = [{ entryId: "kb_fee", title: "Application fee", snippet: "The application fee is paid on the portal.", score: 1, sourceUrl: "https://www.universityadmissions.se/", lastVerified: T, stale: false }]): KnowledgePort => ({
  async searchKnowledge(q) { return /fee|deadline|round/i.test(q) ? hits : []; },
});

export function stubDocuments(): DocumentsPort {
  const projects: DocumentProject[] = [];
  return {
    async getStartInfo() { return { aiPolicy: { level: "allowed", mustAcknowledge: false, aiBlocked: false }, existingProjectId: null }; },
    async startDocument(userId, target, docType) { const p = { id: `proj_${projects.length + 1}`, userId, target, docType, status: "interview", revisionsUsed: 0, currentVersionId: null, isAiGenerated: false, createdAt: T, updatedAt: T } as DocumentProject; projects.push(p); return p; },
    async buildContext(_u, id) { return { requirement: { type: "sop", required: true, aiAssistance: "allowed" }, targetFacts: { name: `Target of ${id}` } } as never; },
    async interview() { return { questions: [{ id: "q1", text: "What drew you to data science?" }], done: false }; },
    async draft() { return { number: 1, wordCount: 480 }; },
    async revise() { return { number: 2, wordCount: 500 }; },
    async listProjects(userId) { return projects.filter((p) => p.userId === userId); },
  };
}
export const stubNotifications = (): NotificationsPort & { sent: unknown[] } => { const sent: unknown[] = []; return { sent, async notify(e) { sent.push(e); return []; } }; };

export const fixtureUser: Actor = { userId: "user_1", anonymousId: null, roles: ["student"] };
