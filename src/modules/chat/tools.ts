import { ChatToolInputs, type Actor, type ChatToolInput, type ChatToolName, type ChatToolResult, type Entitlements, type ProgramEditionView, type UpgradeHint } from "@/contracts";
import { profileMissing, readyToMatch } from "./profile-helpers";
import { wrapUntrusted } from "./safety";
import type { ToolContext } from "./types";

type Res = ChatToolResult;
const okRes = (data: unknown, ui: Res["ui"] = "none"): Res => ({ ok: true, data, ui });
const upgradeRes = (upgrade: UpgradeHint): Res => ({ ok: false, upgrade, ui: "none" });
const need = (what: string, missing: string[]): Res => ({ ok: false, data: { error: "missing_information", what, missing }, ui: "none" });
const fail = (error: string, extra: Record<string, unknown> = {}): Res => ({ ok: false, data: { error, ...extra }, ui: "none" });
const dateOf = (d?: { at: string; timeZone: string }) => (d ? { at: d.at, timeZone: d.timeZone } : undefined);

export function programCard(v: ProgramEditionView) {
  const { edition: e, program: p, university: u } = v;
  return {
    editionId: e.id, programme: p.name, university: u.name, city: u.city, field: p.field, language: p.language, credits: p.credits,
    intake: `${e.intakeTerm} ${e.academicYear}`, status: e.status, programCode: e.programCode,
    applicationDeadline: dateOf(e.deadlines.application), documentsDeadline: dateOf(e.deadlines.documents),
    tuition: e.tuition.euFree ? { tuitionTotal: e.tuition.tuitionTotal, applicationFee: e.tuition.applicationFee, euFree: true } : e.tuition,
    needsVerification: e.needsVerification, verifiedAt: e.verifiedAt,
  };
}

export const documentStartHref = (target: { type: string; id: string }, docType: string) => `/documents/start?${new URLSearchParams({ target: `${target.type}:${target.id}`, type: docType }).toString()}`;
const isAppError = (e: unknown): e is { code: string; message: string; upgrade?: UpgradeHint } => typeof e === "object" && e !== null && (e as { name?: string }).name === "AppError";
/** Plan gate for document tools; the model never decides access. */
function docGate(ctx: ToolContext): Res | null {
  const d = ctx.entitlements.documents;
  if (ctx.entitlements.features.aiDocuments && d.remaining !== 0) return null;
  return upgradeRes({ feature: "documents", requiredPlan: ctx.entitlements.plan === "free" ? "pro" : "premium", message: !ctx.entitlements.features.aiDocuments ? "AI document writing is part of Pro." : ctx.entitlements.plan === "free" ? "You have used your free starter document. Pro includes more." : "You have used your document slots for this period." });
}
function docError(e: unknown): Res {
  if (isAppError(e)) {
    if (e.code === "entitlement_required" && e.upgrade) return upgradeRes(e.upgrade);
    if (e.code === "budget_exhausted") return fail("budget_exhausted", { message: "The AI budget is used up, so I can't draft right now. Your documents stay available." });
    if (e.code === "ai_disabled") return fail("ai_not_allowed", { message: "AI help is not allowed for this document." });
    if (e.code === "not_found" || e.code === "forbidden") return fail("not_found");
  }
  throw e;
}
const accountGate = (what: string): Res => ({ ok: false, data: { error: "account_required", message: `Create a free account to ${what}. Everything you have told me so far is kept.` }, ui: "none" });

async function views(ctx: ToolContext, ids: string[]): Promise<ProgramEditionView[]> {
  const out = await Promise.all(ids.map((id) => ctx.deps.catalog.getEdition(id)));
  return out.filter((v): v is ProgramEditionView => !!v);
}

type In<N extends ChatToolName> = ChatToolInput<N>;
export const TOOLS: { [N in ChatToolName]: (ctx: ToolContext, input: In<N>) => Promise<Res> } = {
  async updateProfile(ctx, { patch }) {
    const profile = await ctx.deps.accounts.updateProfile(ctx.actor, patch);
    return okRes({ saved: true, profileVersion: profile.version, ...profileMissing(profile) }, "profile_panel");
  },
  async getProfile(ctx) {
    const p = await ctx.profile();
    return okRes({ profile: p ? { personal: p.personal, academic: p.academic, preferences: p.preferences } : null, ...profileMissing(p) }, "profile_panel");
  },
  async searchPrograms(ctx, { filters }) {
    const page = await ctx.deps.catalog.searchEditions(filters, { limit: 8 });
    return okRes({ programmes: page.items.map(programCard) }, "match_cards");
  },
  async matchPrograms(ctx, { filters }) {
    const p = await ctx.profile();
    if (!readyToMatch(p)) return need("matching needs your degree, field, grade and English test (or plan)", profileMissing(p).missing.slice(0, 4));
    const results = await ctx.deps.matching.matchPrograms(p!, filters);
    const vs = await views(ctx, results.map((r) => r.programEditionId));
    const cards = results.flatMap((r) => {
      const v = vs.find((x) => x.edition.id === r.programEditionId);
      if (!v) return [];
      return [{ ...programCard(v), verdict: r.eligibility.verdict, rank: r.rank, fitReasons: r.fitReasons,
        unmet: r.eligibility.criteria.filter((c) => c.status !== "met").map((c) => ({ kind: c.kind, status: c.status, note: (c as { note?: string }).note })),
        whatIsMissing: r.whatIsMissing, explanation: r.explanation }];
    });
    return okRes({ matches: cards, note: "Verdicts come from the eligibility engine; report them as given." }, "match_cards");
  },
  async getProgram(ctx, { editionId }) {
    const [v] = await views(ctx, [editionId]);
    if (!v) return fail("not_found");
    const urls = await ctx.deps.catalog.buildPortalUrls(editionId);
    return okRes({ ...programCard(v), about: v.program.editorial?.about, portal: urls }, "match_cards");
  },
  async comparePrograms(ctx, { editionIds }) {
    const vs = await views(ctx, editionIds);
    if (vs.length < 2) return fail("not_found");
    return okRes({ compare: vs.map(programCard) }, "match_cards");
  },
  async createGuide(ctx, { editionIds, scholarshipEditionIds }) {
    const p = await ctx.profile();
    if (!p) return need("a profile before a plan", profileMissing(p).missing.slice(0, 4));
    if (scholarshipEditionIds?.length && !ctx.entitlements.features.scholarshipMatching)
      return upgradeRes({ feature: "scholarships", requiredPlan: "pro", message: "The scholarship track is part of Pro. Your admission, visa and pre-arrival plan is free." });
    const guide = await ctx.deps.guides.createGuide(p, editionIds, { scholarshipEditionIds });
    const next = guide.steps.filter((s) => s.status === "current" || s.status === "pending").slice(0, 5);
    return okRes({ guideId: guide.id, programmes: guide.programs.length, steps: guide.steps.length, next: next.map((s) => ({ stepId: s.id, title: s.title, track: s.trackKey, due: dateOf(s.due), status: s.status })) }, "step_card");
  },
  async getGuide(ctx) {
    const g = await ctx.deps.guides.getGuide(ctx.actor);
    if (!g) return fail("no_guide", { hint: "Offer to build one with createGuide after the student picks programmes." });
    return okRes({ guideId: g.id, timeZone: g.timeZone, steps: g.steps.map((s) => ({ stepId: s.id, title: s.title, track: s.trackKey, status: s.status, due: dateOf(s.due) })) }, "step_card");
  },
  async completeStep(ctx, { stepId, answers }) {
    const g = await ctx.deps.guides.getGuide(ctx.actor);
    if (!g || !g.steps.some((s) => s.id === stepId)) return fail("not_found");
    const updated = await ctx.deps.guides.completeStep(g.id, stepId, answers);
    const step = updated.steps.find((s) => s.id === stepId);
    const next = updated.steps.find((s) => s.status === "current");
    return okRes({ completed: step?.title, next: next ? { stepId: next.id, title: next.title, due: dateOf(next.due) } : null }, "step_card");
  },
  async explainStep(ctx, { stepId }) {
    const g = await ctx.deps.guides.getGuide(ctx.actor);
    const s = g?.steps.find((x) => x.id === stepId);
    if (!s) return fail("not_found");
    const text = s.blocks.flatMap((b) => (b.type === "richText" ? [(b as { markdown?: string; text?: string }).markdown ?? (b as { text?: string }).text ?? ""] : [])).join("\n");
    return okRes({ stepId, title: s.title, status: s.status, due: dateOf(s.due), content: wrapUntrusted("step", text.slice(0, 2500)) }, "step_card");
  },
  async getDeadlines(ctx, { withinDays }) {
    const g = await ctx.deps.guides.getGuide(ctx.actor);
    if (!g) return fail("no_guide");
    const all = await ctx.deps.guides.computeDeadlines(g.id);
    const limit = withinDays ? ctx.deps.now().getTime() + withinDays * 86_400_000 : Infinity;
    const items = all.filter((d) => Date.parse(d.due.at) <= limit).sort((a, b) => Date.parse(a.due.at) - Date.parse(b.due.at))
      .map((d) => ({ stepId: d.stepId, title: g.steps.find((s) => s.id === d.stepId)?.title, at: d.due.at, timeZone: d.due.timeZone }));
    return okRes({ deadlines: items }, "deadline_timeline");
  },
  async searchKnowledge(ctx, { query, limit }) {
    const hits = await ctx.deps.knowledge.searchKnowledge(query, { limit });
    if (!hits.length) return okRes({ hits: [], note: "Nothing found. Tell the student to verify on the official page; do not guess." });
    return okRes({ hits: hits.map((h) => ({ title: h.title, snippet: wrapUntrusted(`kb:${h.entryId}`, h.snippet), sourceUrl: h.sourceUrl, lastVerified: h.lastVerified, stale: h.stale, verifyNote: h.stale ? "Entry is past its verify-by date: tell the student to verify on the official page." : undefined })) });
  },
  async findScholarships(ctx, { editionId }) {
    const p = await ctx.profile();
    if (!p) return need("a profile to match scholarships", profileMissing(p).missing.slice(0, 3));
    const s = await ctx.deps.matching.matchScholarships(p, ctx.entitlements, editionId);
    if (s.full === null)
      return { ok: true, data: { count: s.count, teaser: true }, upgrade: { feature: "scholarships", requiredPlan: "pro", message: `You may qualify for ${s.count} scholarship${s.count === 1 ? "" : "s"}. Pro shows which ones and adds a scholarship track to your plan.` }, ui: "none" };
    return okRes({ count: s.count, scholarships: s.full.map((r) => ({ scholarshipEditionId: r.scholarshipEditionId, programEditionId: r.programEditionId, verdict: r.verdict, unmet: r.criteria.filter((c) => c.status !== "met").length })) });
  },
  async requestHumanAdvisor(ctx, { reason }) {
    if (!ctx.entitlements.features.advisor) {
      const { support } = ctx.deps.config;
      return { ok: false, upgrade: { feature: "advisor", requiredPlan: "premium", message: "A personal advisor is part of Premium." }, data: { support: { whatsappUrl: support.whatsappUrl, email: support.email, hours: support.hours } }, ui: "none" };
    }
    if (!ctx.actor.userId) return accountGate("be matched with an advisor");
    await ctx.deps.notifications.notify({ userId: ctx.actor.userId, key: "advisor.requested", vars: { reason: (reason ?? "").slice(0, 200) }, idempotencyKey: `advisor:${ctx.conversationId}` });
    return okRes({ requested: true, message: "Your advisor has been notified and will reply in your inbox." });
  },
  async startDocument(ctx, { target, docType }) {
    if (!ctx.actor.userId) return accountGate("write documents");
    const userId = ctx.actor.userId;
    const d = ctx.entitlements.documents;
    const gate = docGate(ctx);
    if (gate) return gate;
    try {
      const info = await ctx.deps.documents.getStartInfo(userId, target, docType);
      if (info.aiPolicy.aiBlocked) return { ok: false, data: { error: "ai_not_allowed", message: "This university does not allow AI-written text for this document.", note: info.aiPolicy.note }, ui: "none" };
      // Restricted AI policy: the student must read and acknowledge the rule on the start page first.
      if (info.aiPolicy.mustAcknowledge) return okRes({ needsAcknowledgement: true, aiPolicyNote: info.aiPolicy.note, startUrl: documentStartHref(target, docType), message: "Please read the university's AI rule on the start page, then continue." }, "document_editor");
      const project = await ctx.deps.documents.startDocument(userId, target, docType);
      const context = await ctx.deps.documents.buildContext(userId, project.id);
      const iv = await ctx.deps.documents.interview(userId, project.id);
      return okRes({ projectId: project.id, docType, target: context.targetFacts.name, aiPolicy: context.requirement.aiAssistance, aiPolicyNote: context.requirement.aiAssistanceNote, wordLimit: context.requirement.wordLimit, questions: iv.questions.map((q) => q.text), editorUrl: `/documents/${project.id}`, slotsRemaining: d.remaining }, "document_editor");
    } catch (e) { return docError(e); }
  },
  async draftDocument(ctx, { projectId, instruction }) {
    if (!ctx.actor.userId) return accountGate("write documents");
    const userId = ctx.actor.userId;
    const gate = docGate(ctx);
    if (gate) return gate;
    try {
      const owned = (await ctx.deps.documents.listProjects(userId)).some((p) => p.id === projectId);
      if (!owned) return fail("not_found");
      // The documents module meters the slot (first draft only, idempotent); chat never consumes slots.
      const v = instruction ? await ctx.deps.documents.revise(userId, projectId, instruction) : await ctx.deps.documents.draft(userId, projectId);
      return okRes({ projectId, version: v.number, wordCount: v.wordCount, editorUrl: `/documents/${projectId}`, note: "Draft is in the editor; the student reviews and edits it." }, "document_editor");
    } catch (e) { return docError(e); }
  },
};

export const toolNames = Object.keys(TOOLS) as ChatToolName[];

/** Validate with Zod, check, run, never throw. A tool failing never breaks the turn and never leaks internals. */
export async function executeTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<{ name: ChatToolName | null; result: Res }> {
  if (!Object.hasOwn(ChatToolInputs, name)) return { name: null, result: fail("unknown_tool") }; // `in` would accept "constructor" and "__proto__" from a model that was told to try them
  const n = name as ChatToolName;
  const parsed = ChatToolInputs[n].safeParse(rawInput ?? {});
  if (!parsed.success) return { name: null, result: fail("invalid_input", { issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`) }) };
  try {
    const run = TOOLS[n] as (c: ToolContext, i: unknown) => Promise<Res>;
    return { name: n, result: await run(ctx, parsed.data) };
  } catch (e) {
    ctx.deps.logger.warn("tool.failed", { tool: n, code: e instanceof Error ? e.name : "error" });
    return { name: n, result: fail("tool_failed", { retryable: true }) };
  }
}

export async function entitlementsFor(actor: Actor, deps: ToolContext["deps"], fallback: (id: string) => Entitlements): Promise<Entitlements> {
  const key = actor.userId ?? `anon:${actor.anonymousId ?? "unknown"}`;
  if (!actor.userId) return fallback(key);
  try { return await deps.billing.getEntitlements(actor.userId); } catch { return fallback(key); }
}
