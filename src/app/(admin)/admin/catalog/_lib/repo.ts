import { randomUUID } from "node:crypto";
import { AppError, type AdmissionPeriod, type KnowledgeEntry, type Program, type ProgramEdition, type ProgramEditionView, type Scholarship, type ScholarshipEdition, type ScholarshipProgramLink, type University } from "@/contracts";
import { getCatalog, getContentStore, type CountryRecord, type PortalTemplates } from "@/modules/catalog";
import { getKnowledge } from "@/modules/knowledge";
import { assertCheckerIsNotMaker, assertPublicTransition, assertReviewTransition } from "./lifecycle";
import { cloneForNextIntake } from "./rollforward";
import { getStore, type BlogPost, type CatalogAdminStore } from "./store";
import { publishProblems } from "./scholarships";

const st = (): CatalogAdminStore => getStore();

// Everything catalogue-shaped goes through `@/modules/catalog` (Prisma in real mode, in-memory in fake mode).
// Only the review RULES live here (lifecycle transitions, maker-checker, roll-forward cloning); the service stores.
const cat = () => getCatalog();

// ───────────── countries (one source of truth for every country picker)
export const listCountries = () => cat().listCountries();
export const listStudyDestinations = () => cat().listStudyDestinations();
export const saveCountry = (c: CountryRecord, actorId: string) => cat().saveCountry(c, actorId);

// ───────────── universities
export const listUniversities = (): Promise<University[]> => cat().listAllUniversities();
export const getUniversity = async (id: string): Promise<University | null> => (await cat().listAllUniversities()).find((u) => u.id === id) ?? null;
export const saveUniversity = (u: University, actorId: string): Promise<University> => cat().saveUniversity(u, actorId);
export const mergeUniversities = (keepId: string, dropId: string, actorId: string) => cat().mergeUniversities(keepId, dropId, actorId);

// ───────────── programmes & editions
export const listPrograms = (): Promise<Program[]> => cat().listPrograms();
export const getProgram = async (id: string): Promise<Program | null> => (await cat().listPrograms()).find((p) => p.id === id) ?? null;
export const saveProgram = (p: Program, actorId: string): Promise<Program> => cat().saveProgram(p, actorId);
export const mergePrograms = (keepId: string, dropId: string, actorId: string) => cat().mergePrograms(keepId, dropId, actorId);
/** Every edition whatever its review status. */
export const listEditionViews = (): Promise<ProgramEditionView[]> => cat().listAllEditions();
export const getEditionView = async (id: string): Promise<ProgramEditionView | null> => (await cat().getEditionAdmin(id))?.view ?? null;
export const getEditionAdmin = (id: string) => cat().getEditionAdmin(id);
export const listCodeHistory = (programId: string) => cat().listCodeHistory(programId);
export const listPeriods = (): Promise<AdmissionPeriod[]> => cat().listAdmissionPeriods();
export const savePeriod = (p: AdmissionPeriod, actorId: string) => cat().saveAdmissionPeriod(p, actorId);
export const getTemplates = () => cat().getPortalTemplates();
export const saveTemplates = (t: Omit<PortalTemplates, "version">, actorId: string) => cat().savePortalTemplates(t, actorId);

/** Save never publishes. A changed code is appended to the code history so old links still resolve. */
export async function saveEditionDraft(e: ProgramEdition, actor: { userId: string }, opts: { submit?: boolean } = {}): Promise<ProgramEdition> {
  const prev = (await cat().getEditionAdmin(e.id))?.view.edition;
  if (prev && prev.reviewStatus === "published") throw new AppError("conflict", "Published editions are edited through a new draft (reopen it first).");
  const to = opts.submit ? "in_review" : "draft";
  if (prev && prev.reviewStatus !== to) assertReviewTransition(prev.reviewStatus, to);
  return cat().saveEditionDraft({ ...e, reviewStatus: to }, actor.userId, { submit: opts.submit });
}

/** Only a person (never ingestion/AI) can publish: maker-checker; the catalogue service emits edition.published. */
export async function publishEdition(id: string, approver: { userId: string; roles: string[] }): Promise<ProgramEdition> {
  const cur = await cat().getEditionAdmin(id);
  if (!cur) throw new AppError("not_found", "Edition not found");
  assertReviewTransition(cur.view.edition.reviewStatus, "published");
  assertCheckerIsNotMaker(cur.submission.submittedBy, approver);
  return cat().publishEdition(id, approver.userId);
}
export async function sendBack(id: string, actor: { userId: string }, note?: string): Promise<ProgramEdition> {
  const cur = await cat().getEditionAdmin(id);
  if (!cur) throw new AppError("not_found", "Edition not found");
  assertReviewTransition(cur.view.edition.reviewStatus, "draft");
  return cat().sendBackEdition(id, actor.userId, note);
}
export async function setPublicStatus(id: string, to: ProgramEdition["status"]): Promise<ProgramEdition> {
  const cur = await cat().getEditionAdmin(id);
  if (!cur) throw new AppError("not_found", "Edition not found");
  assertPublicTransition(cur.view.edition.status, to);
  return cat().setEditionStatus(id, to, "system");
}
export const applyImportedDrafts = (editions: ProgramEdition[], actor: { userId: string }): Promise<number> => cat().saveEditionDrafts(editions, actor.userId);

/** Roll-forward: clones of last intake's PUBLISHED editions as DRAFTS in the target period. Never publishes. */
export async function prepareNextIntake(target: { admissionPeriodId: string; universityId?: string }, actor: { userId: string }): Promise<ProgramEdition[]> {
  const [periods, views] = await Promise.all([cat().listAdmissionPeriods(), cat().listAllEditions()]);
  const period = periods.find((p) => p.id === target.admissionPeriodId);
  if (!period) throw new AppError("not_found", "Admission period not found");
  const source = views.filter((v) => v.edition.reviewStatus === "published" && v.edition.admissionPeriodId !== period.id && (!target.universityId || v.university.id === target.universityId)).map((v) => v.edition);
  const already = new Set(views.filter((v) => v.edition.admissionPeriodId === period.id).map((v) => v.edition.programId));
  const clones = cloneForNextIntake(source.filter((e) => !already.has(e.programId)), { admissionPeriodId: period.id, academicYear: period.year, intakeTerm: period.term, periodCode: period.portalPeriodCode, periodId: period.portalPeriodId }, () => randomUUID());
  await cat().saveEditionDrafts(clones, actor.userId);
  return clones;
}

// ───────────── scholarships
export const listScholarships = () => cat().listAllScholarships();
export const getScholarshipAdmin = (id: string) => cat().getScholarshipEditionAdmin(id);
/** Links of one scholarship edition, or (`all`) of every scholarship edition (SI list diffing). */
export async function listScholarshipLinks(editionId: string, o: { all?: boolean } = {}): Promise<ScholarshipProgramLink[]> {
  if (!o.all) return cat().listLinks(editionId);
  const all = await cat().listAllScholarships();
  return (await Promise.all(all.flatMap((s) => s.editions.map((e) => cat().listLinks(e.id))))).flat();
}
export const setSiEligible = (ids: string[], eligible: boolean) => cat().setSiEligible(ids, eligible);
export const saveScholarship = (sc: Scholarship, ed: ScholarshipEdition, actor: { userId: string }): Promise<ScholarshipEdition> => cat().saveScholarship(sc, ed, actor.userId);
export async function publishScholarshipEdition(id: string, actor: { userId: string }): Promise<ScholarshipEdition> {
  const cur = await cat().getScholarshipEditionAdmin(id);
  if (!cur) throw new AppError("not_found", "Scholarship edition not found");
  const problems = publishProblems(cur.edition);
  if (problems.length) throw new AppError("validation_failed", `Cannot publish: ${problems.join("; ")}`);
  return cat().publishScholarshipEdition(id, actor.userId);
}
export const addLinks = (links: ScholarshipProgramLink[], actor: { userId: string }): Promise<number> => cat().addScholarshipLinks(links, actor.userId);

// ───────────── knowledge ─────────────
export async function listKnowledge(): Promise<KnowledgeEntry[]> {
  const k = getKnowledge();
  const ids = new Set(st().knowledgeIds);
  const anyApi = k as unknown as { listEntries?: () => Promise<KnowledgeEntry[]> };
  if (anyApi.listEntries) return anyApi.listEntries(); // WS-F ask: list all entries (any status)
  const hits = await k.searchKnowledge("sweden admission", { limit: 50 }).catch(() => []);
  hits.forEach((h) => ids.add(h.entryId));
  const out = await Promise.all([...ids].map((id) => k.getEntry(id)));
  return out.filter((e): e is KnowledgeEntry => !!e);
}
export async function saveKnowledge(e: KnowledgeEntry, actor: { userId: string }): Promise<KnowledgeEntry> {
  const s = st();
  const prev = await getKnowledge().getEntry(e.id);
  s.knowledgeIds.add(e.id);
  return getKnowledge().upsertEntry({ ...e, status: e.status === "published" ? "draft" : e.status, version: (prev?.version ?? 0) + 1 }, actor.userId);
}
/** Saved versions come from the knowledge module's own history (a table in the database), not from this process. */
export const knowledgeVersions = (id: string) => getKnowledge().listVersions(id);
export async function rollbackKnowledge(id: string, version: number, actor: { userId: string }): Promise<KnowledgeEntry> {
  const [current, old] = await Promise.all([getKnowledge().getEntry(id), getKnowledge().listVersions(id).then((vs) => vs.find((v) => v.version === version))]);
  if (!old || !current) throw new AppError("not_found", "Version not found");
  // Only the text is versioned: restore it onto the entry's current facts (source, scope, owner) as a new draft version.
  return saveKnowledge({ ...current, title: old.title, body: old.body, status: "draft" }, actor);
}

// ───────────── content ─────────────
export const listPosts = (): Promise<BlogPost[]> => getContentStore().listPosts();
