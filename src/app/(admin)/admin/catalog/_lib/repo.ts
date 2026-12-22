import { AppError, type KnowledgeEntry, type Program, type ProgramEdition, type ProgramEditionView, type Scholarship, type ScholarshipEdition, type ScholarshipProgramLink, type University } from "@/contracts";
import { getCatalog } from "@/modules/catalog";
import { getKnowledge } from "@/modules/knowledge";
import { assertCheckerIsNotMaker, assertPublicTransition, assertReviewTransition } from "./lifecycle";
import { cloneForNextIntake } from "./rollforward";
import { getStore, type BlogPost, type CatalogAdminStore } from "./store";
import { publishProblems } from "./scholarships";

const st = (): CatalogAdminStore => getStore();

// ───────────── universities ─────────────
export const listUniversities = (): University[] => [...st().universities.values()].sort((a, b) => a.name.localeCompare(b.name));
export function saveUniversity(u: University): University {
  const s = st();
  const dupCode = u.universityCode && [...s.universities.values()].find((x) => x.id !== u.id && x.universityCode === u.universityCode);
  if (dupCode) throw new AppError("conflict", `University code ${u.universityCode} is already used by ${dupCode.name}`);
  s.universities.set(u.id, u);
  return u;
}
export function mergeUniversities(keepId: string, dropId: string): { moved: number } {
  const s = st();
  if (keepId === dropId || !s.universities.has(keepId) || !s.universities.has(dropId)) throw new AppError("not_found", "Universities not found");
  let moved = 0;
  for (const p of s.programs.values()) if (p.universityId === dropId) { p.universityId = keepId; moved++; }
  s.universities.delete(dropId);
  return { moved };
}

// ───────────── programmes & editions ─────────────
export const listPrograms = (): Program[] => [...st().programs.values()];
export function saveProgram(p: Program): Program {
  const s = st();
  if (!s.universities.has(p.universityId)) throw new AppError("validation_failed", "Unknown university");
  const clash = [...s.programs.values()].find((x) => x.slug === p.slug && x.id !== p.id);
  if (clash) throw new AppError("conflict", `Slug ${p.slug} is already used`);
  s.programs.set(p.id, p);
  return p;
}
export function listEditionViews(): ProgramEditionView[] {
  const s = st();
  return [...s.editions.values()].flatMap((edition) => {
    const program = s.programs.get(edition.programId);
    const university = program && s.universities.get(program.universityId);
    return program && university ? [{ edition, program, university }] : [];
  });
}
export const getEditionView = (id: string) => listEditionViews().find((v) => v.edition.id === id) ?? null;

/** Save never publishes. A changed code is appended to the code history so old links still resolve. */
export function saveEditionDraft(e: ProgramEdition, actor: { userId: string }, opts: { submit?: boolean } = {}): ProgramEdition {
  const s = st();
  const prev = s.editions.get(e.id);
  if (prev && prev.reviewStatus === "published") throw new AppError("conflict", "Published editions are edited through a new draft (reopen it first).");
  const next: ProgramEdition = { ...e, reviewStatus: opts.submit ? "in_review" : "draft" };
  if (prev) assertReviewTransition(prev.reviewStatus === next.reviewStatus ? "draft" : prev.reviewStatus, next.reviewStatus === prev.reviewStatus ? "draft" : next.reviewStatus);
  if (!prev || prev.programCode !== e.programCode) s.codeHistory.push({ programId: e.programId, code: e.programCode, editionId: e.id });
  s.editions.set(e.id, next);
  if (opts.submit) s.submissions.set(e.id, { editionId: e.id, submittedBy: actor.userId, submittedAt: new Date().toISOString() });
  return next;
}

/** Only a person (never ingestion/AI) can publish: maker-checker; pushes to the public catalog service. */
export async function publishEdition(id: string, approver: { userId: string; roles: string[] }): Promise<ProgramEdition> {
  const s = st();
  const e = s.editions.get(id);
  if (!e) throw new AppError("not_found", "Edition not found");
  assertReviewTransition(e.reviewStatus, "published");
  assertCheckerIsNotMaker(s.submissions.get(id)?.submittedBy, approver);
  const published: ProgramEdition = { ...e, reviewStatus: "published", needsVerification: [], verifiedAt: new Date().toISOString(), verifiedBy: approver.userId };
  s.editions.set(id, published);
  const catalog = getCatalog();
  await catalog.upsertEdition(published, approver.userId);
  await catalog.publishEdition(id, approver.userId);
  s.submissions.delete(id);
  return published;
}
export function sendBack(id: string): ProgramEdition {
  const e = st().editions.get(id);
  if (!e) throw new AppError("not_found", "Edition not found");
  assertReviewTransition(e.reviewStatus, "draft");
  const d = { ...e, reviewStatus: "draft" as const };
  st().editions.set(id, d);
  return d;
}
export function setPublicStatus(id: string, to: ProgramEdition["status"]): ProgramEdition {
  const e = st().editions.get(id);
  if (!e) throw new AppError("not_found", "Edition not found");
  assertPublicTransition(e.status, to);
  const n = { ...e, status: to };
  st().editions.set(id, n);
  return n;
}
export function mergePrograms(keepId: string, dropId: string): { editionsMoved: number; redirectSlug: string } {
  const s = st();
  const keep = s.programs.get(keepId), drop = s.programs.get(dropId);
  if (!keep || !drop || keepId === dropId) throw new AppError("not_found", "Programmes not found");
  let editionsMoved = 0;
  for (const e of s.editions.values()) if (e.programId === dropId) { e.programId = keepId; editionsMoved++; }
  for (const h of s.codeHistory) if (h.programId === dropId) h.programId = keepId;
  drop.status = "discontinued";
  s.programs.delete(dropId);
  return { editionsMoved, redirectSlug: drop.slug };
}
export function applyImportedDrafts(editions: ProgramEdition[]): number {
  for (const e of editions) { st().editions.set(e.id, e); }
  return editions.length;
}
export function prepareNextIntake(target: { admissionPeriodId: string; universityId?: string }): ProgramEdition[] {
  const s = st();
  const period = s.periods.get(target.admissionPeriodId);
  if (!period) throw new AppError("not_found", "Admission period not found");
  const source = listEditionViews().filter((v) => v.edition.reviewStatus === "published" && v.edition.admissionPeriodId !== period.id && (!target.universityId || v.university.id === target.universityId)).map((v) => v.edition);
  const already = new Set([...s.editions.values()].filter((e) => e.admissionPeriodId === period.id).map((e) => e.programId));
  const clones = cloneForNextIntake(source.filter((e) => !already.has(e.programId)), { admissionPeriodId: period.id, academicYear: period.year, intakeTerm: period.term, periodCode: period.portalPeriodCode, periodId: period.portalPeriodId }, () => s.nextId("ed"));
  for (const c of clones) { s.editions.set(c.id, c); s.codeHistory.push({ programId: c.programId, code: c.programCode, editionId: c.id }); }
  return clones;
}

// ───────────── scholarships ─────────────
export const listScholarships = () => [...st().scholarships.values()].map((sc) => ({ scholarship: sc, editions: [...st().scholarshipEditions.values()].filter((e) => e.scholarshipId === sc.id) }));
export function saveScholarship(sc: Scholarship, ed: ScholarshipEdition): ScholarshipEdition {
  const s = st();
  s.scholarships.set(sc.id, sc);
  const prev = s.scholarshipEditions.get(ed.id);
  if (prev?.reviewStatus === "published") throw new AppError("conflict", "Published scholarship editions are changed through a new draft.");
  const next = { ...ed, reviewStatus: "draft" as const };
  s.scholarshipEditions.set(ed.id, next);
  return next;
}
export function publishScholarshipEdition(id: string, actor: { userId: string }): ScholarshipEdition {
  const s = st();
  const e = s.scholarshipEditions.get(id);
  if (!e) throw new AppError("not_found", "Scholarship edition not found");
  const problems = publishProblems(e);
  if (problems.length) throw new AppError("validation_failed", `Cannot publish: ${problems.join("; ")}`);
  const p = { ...e, reviewStatus: "published" as const, lastVerified: new Date().toISOString() };
  s.scholarshipEditions.set(id, p);
  return p;
}
export function addLinks(links: ScholarshipProgramLink[]): number {
  const s = st();
  let added = 0;
  for (const l of links) {
    if (!l.source?.url) throw new AppError("validation_failed", "Every programme link needs a source");
    if (!s.scholarshipLinks.some((x) => x.scholarshipEditionId === l.scholarshipEditionId && x.programEditionId === l.programEditionId)) { s.scholarshipLinks.push(l); added++; }
  }
  return added;
}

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
  if (prev) s.knowledgeVersions.set(e.id, [...(s.knowledgeVersions.get(e.id) ?? []), prev]);
  s.knowledgeIds.add(e.id);
  return getKnowledge().upsertEntry({ ...e, status: e.status === "published" ? "draft" : e.status, version: (prev?.version ?? 0) + 1 }, actor.userId);
}
export async function rollbackKnowledge(id: string, version: number, actor: { userId: string }): Promise<KnowledgeEntry> {
  const old = st().knowledgeVersions.get(id)?.find((v) => v.version === version);
  if (!old) throw new AppError("not_found", "Version not found");
  return saveKnowledge({ ...old, status: "draft" }, actor);
}

// ───────────── content ─────────────
export const listPosts = (): BlogPost[] => [...st().posts.values()];
