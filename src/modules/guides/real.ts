import { randomUUID } from "node:crypto";
import type { Entitlements } from "@/contracts/billing";
import type { Guide as ContractGuide, ResolveContext as ContractResolveContext, Step, TemplateImpact } from "@/contracts/guide";
import type { ProgramEditionView } from "@/contracts/program";
import type { ScholarshipEdition } from "@/contracts/scholarship";
import type { Scholarship } from "@/contracts/scholarship";
import type { GuidesApi } from "./api";
import { factsFromProfile } from "./facts";
import {
  GuideError, acceptOffer as engineAccept, buildContext, completeStep as engineComplete, createGuide as engineCreate, listDeadlines, markDocumentReady as engineMark, recordOutcome as engineOutcome,
  reresolve, setRanking as engineRank, addProgramme as engineAdd, toStep, type Guide, type GuideEnv, type GuideRepository,
} from "./guide";
import { asUuid } from "./ids";
import { InMemoryGuideRepository } from "./guide";
import { toContractGuide, toContractStep, instanceKeyFor } from "./mapping";
import { SqlGuideRepository } from "./pg-guides";
import { SqlTemplateRepository } from "./pg-templates";
import { resolveTemplates as engineResolve } from "./resolve";
import type { ScholarshipRequirements } from "./scholarship";
import { seedGuideContent } from "./seed-db";
import type { SqlDb } from "./sql";
import { InMemoryTemplateRepository, publishVersion as enginePublish, type TemplateRepository } from "./templates";
import { bundledSeed } from "./seed-data";
import type { StepTemplate, Track } from "./types";

export interface GuidesRealDeps {
  /** SQL port (Prisma or PGlite). Omit for in-memory persistence. */
  sql?: SqlDb;
  catalog: {
    getEdition(id: string): Promise<ProgramEditionView | null>;
    getScholarshipEdition(id: string): Promise<{ scholarship: Scholarship; edition: ScholarshipEdition } | null>;
  };
  billing: { getEntitlements(userId: string): Promise<Pick<Entitlements, "features">> };
  now?: () => Date;
  /** Portal limit on programmes per application; leave undefined until verified (never guessed). */
  portalMaxProgrammes?: number;
  autoSeed?: boolean;
}

type Repos = { guides: GuideRepository & { latestForUser?(u: string): Promise<Guide | null> }; templates: TemplateRepository & { listTracks(): Promise<Track[]>; upsertTracks?(t: Track[]): Promise<void>; listHeads?(): Promise<StepTemplate[]> } };

/** In-memory twin of the SQL template repo (tracks included) for memory mode. */
class MemTemplates extends InMemoryTemplateRepository {
  private tracks: Track[] = [];
  async upsertTracks(t: Track[]) { this.tracks = t; }
  async listTracks() { return this.tracks; }
}

export type GuidesRealApi = GuidesApi & { listDeadlinesBetween(from: string, to: string): Promise<ReturnType<typeof listDeadlines>>; seed(): Promise<unknown>; ready: Promise<unknown> };

export function createGuidesReal(deps: GuidesRealDeps): GuidesRealApi {
  const now = () => (deps.now ?? (() => new Date()))().toISOString();
  let repos: Repos;
  if (deps.sql) {
    const t = new SqlTemplateRepository(deps.sql);
    repos = { templates: t, guides: new SqlGuideRepository(deps.sql, t) };
  } else {
    repos = { templates: new MemTemplates(), guides: new InMemoryGuideRepository() };
  }
  const sqlTemplates = deps.sql ? (repos.templates as SqlTemplateRepository) : null;
  const seed = async () => {
    if (sqlTemplates) return seedGuideContent(sqlTemplates, { maxProgrammes: deps.portalMaxProgrammes });
    const b = bundledSeed({ maxProgrammes: deps.portalMaxProgrammes });
    await repos.templates.upsertTracks?.(b.tracks);
    for (const t of b.templates) if (!(await repos.templates.getLive(t.id))) await repos.templates.publish({ ...t, version: 1, status: "published" });
    return { tracks: b.tracks.length, templates: b.templates.length, skipped: false };
  };
  const ready: Promise<unknown> = deps.autoSeed === false ? Promise.resolve() : seed();
  ready.catch(() => undefined);

  const anchorMap = (e: ProgramEditionView["edition"]["deadlines"]) => {
    const m: Record<string, { at: string; timeZone: string }> = {};
    const put = (k: string, d?: { at: string; timeZone: string }) => { if (d) m[k] = { at: d.at, timeZone: d.timeZone }; };
    put("program_application", e.application); put("program_documents", e.documents); put("program_late", e.lateApplication);
    put("program_tuition", e.tuitionPayment); put("admission_decision", e.admissionResults); put("program_reply", e.reply);
    return m;
  };
  const toRequirements = (id: string, se: { scholarship: Scholarship; edition: ScholarshipEdition }): ScholarshipRequirements => {
    const r = se.edition.requirements;
    return {
      scholarshipId: id, name: se.scholarship.name, applicationMode: r.applicationMode, applyUrl: r.applyUrl, sourceUrl: se.edition.sources[0]?.url,
      documents: r.documents.map((d, i) => ({ id: `${d.type}-${i + 1}`, documentType: d.type, required: d.required, templateUrl: d.templateUrl, wordLimit: d.wordLimit })),
      essayPrompts: r.essayPrompts.map((e) => ({ id: e.id, prompt: e.prompt, wordLimit: e.wordLimit })),
      references: r.references ? { count: r.references.count, note: r.references.whoMayWrite } : undefined,
      deadline: r.deadlines.submission ? { at: r.deadlines.submission.at, timeZone: r.deadlines.submission.timeZone } : undefined,
      afterAdmission: r.deadlines.relationToAdmission === "after_admission_offer",
    };
  };

  async function envFor(userId: string | null, editionIds: string[], scholarshipIds: string[], featuresOverride?: Record<string, boolean | number>): Promise<GuideEnv> {
    const editions: GuideEnv["editions"] = {};
    for (const id of editionIds) {
      const v = await deps.catalog.getEdition(id);
      if (!v) throw new GuideError("edition_not_found", `Programme edition ${id} was not found`);
      editions[id] = { editionId: id, universityId: v.university.id, destinationId: v.university.country, deadlines: anchorMap(v.edition.deadlines) };
    }
    const scholarships: NonNullable<GuideEnv["scholarships"]> = {};
    for (const id of scholarshipIds) {
      const se = await deps.catalog.getScholarshipEdition(id);
      if (se) scholarships[id] = { requirements: toRequirements(id, se) };
    }
    const features = featuresOverride ?? (userId ? ((await deps.billing.getEntitlements(userId)).features as Record<string, boolean | number>) : {});
    return { templates: await repos.templates.listLive(), tracks: await repos.templates.listTracks(), now, features, editions, scholarships, portalMaxProgrammes: deps.portalMaxProgrammes };
  }
  const envForGuide = (g: Guide) => envFor(g.userId, g.programmes.map((p) => p.editionId), g.scholarshipIds);
  const requireGuide = async (id: string) => { const g = await repos.guides.get(asUuid("guide", id)); if (!g) throw new GuideError("not_found", "Guide not found"); return g; };
  const out = async (g: Guide): Promise<ContractGuide> => toContractGuide(g, await repos.templates.listTracks(), now());
  const save = async (g: Guide) => { await repos.guides.save(g); return out((await repos.guides.get(g.id)) ?? g); };

  const api: Omit<GuidesRealApi, "ready"> & { ready: Promise<unknown> } = {
    seed,
    ready,
    async createGuide(profile, editionIds, opts) {
      if (!profile.userId) throw new GuideError("account_required", "Create an account to save your plan.");
      const scholarshipIds = opts?.scholarshipEditionIds ?? [];
      const env = await envFor(profile.userId, editionIds, scholarshipIds);
      const facts = factsFromProfile(profile as never);
      const g = await engineCreate(repos.guides, { id: randomUUID(), userId: profile.userId, profileId: profile.id, timeZone: profile.personal.timeZone, destinationId: "SE", facts, programmes: editionIds.map((editionId) => ({ editionId })), scholarshipIds }, env);
      return out((await repos.guides.get(g.id)) ?? g);
    },
    async getGuide(actor) {
      if (!actor.userId) return null;
      const g = repos.guides.latestForUser ? await repos.guides.latestForUser(actor.userId) : (await repos.guides.list()).filter((x) => x.userId === actor.userId).pop() ?? null;
      return g ? out(g) : null;
    },
    async completeStep(guideId, stepId, answers) {
      const g = await requireGuide(guideId);
      const key = instanceKeyFor(g, stepId);
      if (!key) throw new GuideError("not_found", "Step not found");
      return save(engineComplete(g, key, await envForGuide(g), answers ?? {}).guide);
    },
    async replan(guideId) {
      const g = await requireGuide(guideId);
      return save(reresolve(g, await envForGuide(g)).guide);
    },
    async computeDeadlines(guideId) {
      const g = await requireGuide(guideId);
      const cg = await out(g);
      return cg.steps.filter((s) => s.due).map((s) => ({ stepId: s.id, due: s.due! }));
    },
    async markDocumentReady(userId, target, docType) {
      const g = await repos.guides.latestForUser?.(userId);
      if (!g) return { completedStepIds: [] };
      const r = engineMark(g, target, docType, await envForGuide(g));
      if (r.completed.length) await repos.guides.save(r.guide);
      const cg = await out(r.guide);
      return { completedStepIds: cg.steps.filter((s) => r.completed.some((k) => instanceKeyFor(r.guide, s.id) === k)).map((s) => s.id) };
    },
    async listTracks() { return repos.templates.listTracks(); },
    async saveTrack(t) {
      const all = await repos.templates.listTracks();
      const ex = all.find((x) => x.key === t.key);
      const saved: Track = { ...t, status: ex ? ex.status : "draft" };
      await repos.templates.upsertTracks?.([...all.filter((x) => x.key !== t.key), saved]);
      return saved;
    },
    async listTemplates(f) {
      const all = repos.templates.listHeads ? await repos.templates.listHeads() : await repos.templates.listLive();
      return all.filter((t) => (!f?.trackKey || t.trackKey === f.trackKey) && (!f?.status || t.status === f.status));
    },
    async resolveTemplates(ctx: ContractResolveContext) {
      const r = await resolveForContext(ctx);
      return [...new Map(r.steps.map((s) => [s.templateId, s.template])).values()];
    },
    async previewTrack(trackKey, ctx): Promise<Step[]> {
      const r = await resolveForContext(ctx);
      const g = { id: "preview" } as Guide;
      const steps = r.steps.map(toStep);
      return steps.filter((s) => s.trackKey === trackKey).map((s, i) => toContractStep(g, s, steps, i, ctx.now));
    },
    async saveDraft(t) { await repos.templates.saveDraft({ ...t, status: t.status === "in_review" ? "in_review" : "draft" }); return (await repos.templates.getDraft(t.id))!; },
    async impact(templateId): Promise<TemplateImpact> {
      const draft = await repos.templates.getDraft(templateId);
      if (!draft) throw new GuideError("not_found", "Template not found");
      const live = await repos.templates.getLive(templateId);
      const candidate: StepTemplate = { ...draft, version: (live?.version ?? 0) + 1, status: "published" };
      let add = 0, update = 0, untouched = 0, affected = 0;
      for (const g of await repos.guides.list()) {
        const env = await envForGuide(g);
        const templates = env.templates.filter((t) => t.id !== candidate.id).concat(candidate);
        const { report } = reresolve(g, env, templates);
        const a = report.added.filter((k) => k.startsWith(candidate.key)).length, u = report.updated.filter((k) => k.startsWith(candidate.key)).length;
        add += a; update += u;
        untouched += g.steps.filter((s) => s.stepKey === candidate.key && s.status === "done").length;
        if (a + u) affected++;
      }
      return { templateId, fromVersion: live?.version ?? 0, toVersion: candidate.version, affectedGuides: affected, stepsToAdd: add, stepsToUpdate: update, stepsUntouched: untouched };
    },
    async publishVersion(templateId, opts) {
      const published = await enginePublish(repos.templates, templateId, now());
      if (opts.addToExistingPlans) for (const g of await repos.guides.list()) await repos.guides.save(reresolve(g, await envForGuide(g)).guide);
      return published;
    },
    async listDeadlinesBetween(from, to) {
      const f = Date.parse(from), t = Date.parse(to);
      return (await repos.guides.list()).flatMap((g) => listDeadlines(g)).filter((d) => d.status === "pending" && Date.parse(d.deadlineAt) >= f && Date.parse(d.deadlineAt) < t);
    },
    async recordOutcome(guideId: string, programEditionId: string, outcome: "admitted" | "rejected") {
      const g = await requireGuide(guideId);
      return save(engineOutcome(g, programEditionId, outcome, await envForGuide(g)));
    },
    async acceptOffer(guideId: string, programEditionId: string) {
      const g = await requireGuide(guideId);
      return save(engineAccept(g, programEditionId, await envForGuide(g)).guide);
    },
    async setRanking(guideId: string, orderedEditionIds: string[]) {
      const g = await requireGuide(guideId);
      return save(engineRank(g, orderedEditionIds, await envForGuide(g)));
    },
    async addProgramme(guideId: string, programEditionId: string) {
      const g = await requireGuide(guideId);
      const env = await envFor(g.userId, [...g.programmes.map((p) => p.editionId), programEditionId], g.scholarshipIds);
      return save(engineAdd(g, programEditionId, env));
    },
  };
  // every call waits for first-use seeding
  return new Proxy(api, { get(t, k, r) { const v = Reflect.get(t, k, r); return typeof v === "function" && k !== "seed" ? async (...a: unknown[]) => { await ready; return (v as (...x: unknown[]) => unknown)(...a); } : v; } }) as unknown as GuidesRealApi;

  async function resolveForContext(ctx: ContractResolveContext) {
    const env = await envFor(null, ctx.programEditionIds, ctx.scholarshipEditionIds, { scholarshipMatching: ctx.plan.tier !== "free" });
    const g: Guide = {
      id: "preview", userId: "preview", destinationId: "SE", facts: factsFromProfile(ctx.profile as never), programmes: ctx.programEditionIds.map((id, i) => ({ editionId: id, rank: i + 1, outcome: "pending", accepted: false })),
      scholarshipIds: ctx.scholarshipEditionIds, steps: [], events: [], gatedTracks: [], suggestAlternatives: false, createdAt: ctx.now, updatedAt: ctx.now,
    };
    return engineResolve({ ...buildContext(g, { ...env, now: () => ctx.now }) });
  }
}
