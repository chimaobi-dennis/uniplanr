import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdmissionPeriod, Program, ProgramEdition, Scholarship, ScholarshipEdition, University } from "@/contracts";
import type { CatalogService } from "../api";
import { createCatalogMemory, seedState } from "../memory";
import { createCatalogPrisma } from "../prisma";
import type { CatalogEvents } from "../events";
import { startTestDb } from "./pg";

const ACTOR = randomUUID();
const CHECKER = randomUUID();
const spy = () => {
  const published: { id: string; slug?: string }[] = [];
  const events: CatalogEvents = {
    async emitPublished(id, slug) { published.push({ id, slug }); },
    async emitChanged() {}, async emitScholarshipExpired() {},
  };
  return { events, published };
};

const dl = (at: string) => ({ at, timeZone: "Europe/Stockholm", label: "Application deadline" });
const uni = (over: Partial<University> = {}): University => ({ id: randomUUID(), name: "Contract University", slug: `contract-${randomUUID().slice(0, 6)}`, universityCode: `C${randomUUID().slice(0, 4)}`, country: "SE", city: "Lund", website: "https://cu.example.edu", timeZone: "Europe/Stockholm", partnership: true, status: "active", ...over });
const prog = (universityId: string, over: Partial<Program> = {}): Program => ({ id: randomUUID(), slug: `prog-${randomUUID().slice(0, 6)}`, universityId, name: "Applied Data Science", level: "master", field: "computer_science", language: "en", credits: 120, durationMonths: 24, studyPace: "full_time", keywords: ["data"], status: "active", editorial: { about: "About" }, courses: ["Statistics"], ...over });
const period = (over: Partial<AdmissionPeriod> = {}): AdmissionPeriod => ({ id: randomUUID(), portalPeriodId: String(Math.floor(Math.random() * 1e6)), portalPeriodCode: `HT_${randomUUID().slice(0, 4)}`, label: "Autumn", term: "autumn", year: 2027, status: "open", ...over });
const edition = (programId: string, admissionPeriodId: string, over: Partial<ProgramEdition> = {}): ProgramEdition => ({
  id: randomUUID(), programId, programCode: `X-${randomUUID().slice(0, 5)}`, academicYear: 2027, intakeTerm: "autumn", admissionPeriodId, status: "open", reviewStatus: "draft",
  deadlines: { application: dl("2027-01-15T22:59:00.000Z"), documents: dl("2027-02-01T22:59:00.000Z") },
  tuition: { tuitionTotal: { amountMinor: 30000000, currency: "SEK" }, applicationFee: { amountMinor: 90000, currency: "SEK" }, euFree: true },
  requirements: { degree: { minLevel: "bachelor", acceptedFields: ["computer_science"], mandatory: true }, languages: [{ test: "ielts_academic", minOverall: 6.5, exemptions: [], mandatory: true }], prerequisites: [], documents: [{ type: "sop", required: true, wordLimit: 600, aiAssistance: "allowed" }], selectionCriteria: [], otherNotes: [] },
  portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "31", programCode: "X-1", linkHealth: "unchecked" },
  sources: [{ id: randomUUID(), kind: "university_page", source: { url: "https://cu.example.edu/ds", quote: "Application deadline 15 January" } }], needsVerification: ["deadlines.application"], ...over,
});
const sch = (over: Partial<Scholarship> = {}): Scholarship => ({ id: randomUUID(), slug: `sch-${randomUUID().slice(0, 6)}`, name: "Synthetic Scholarship", funder: "Synthetic Fund", kind: "si", funderMission: "Open minds", ...over });
const sed = (scholarshipId: string, over: Partial<ScholarshipEdition> = {}): ScholarshipEdition => ({
  id: randomUUID(), scholarshipId, cycle: 2027, amountText: "Full tuition", reviewStatus: "draft", needsVerification: [],
  sources: [{ url: "https://fund.example.org/2027", quote: "Open to non-EU" }],
  requirements: {
    applicationMode: "separate_application", applyUrl: "https://fund.example.org/apply", needsAccount: true,
    eligibility: [{ kind: "nationality", include: ["NG"], exclude: [] }], documents: [{ type: "sop", required: true, aiAssistance: "forbidden" }],
    essayPrompts: [{ id: "e1", prompt: "Why us?", wordLimit: 500 }], references: { count: 2 }, selectionCriteria: [{ criterion: "Merit" }],
    deadlines: { relationToAdmission: "fixed_date", submission: dl("2027-02-20T22:59:00.000Z") }, award: { coverage: ["tuition"], conditions: [], obligations: [] }, unknownFields: ["renewal"],
  }, ...over,
});

type Env = { name: string; make(events: CatalogEvents): CatalogService; stop?: () => Promise<void> };
const envs: Env[] = [];
let pgEnv: Awaited<ReturnType<typeof startTestDb>> | undefined;

beforeAll(async () => {
  envs.push({ name: "memory", make: (events) => createCatalogMemory({ state: seedState({ editions: [] }), events }) });
  pgEnv = await startTestDb();
  envs.push({ name: "prisma (PGlite)", make: (events) => createCatalogPrisma(pgEnv!.client as never, { events }) });
}, 120_000);
afterAll(async () => { await pgEnv?.stop(); });

describe.each([0, 1])("catalogue service %#", (i) => {
  const get = () => {
    const env = envs[i]!;
    const { events, published } = spy();
    return { env, cat: env.make(events), published };
  };

  it("universities: save, read, conflict on code, merge deactivates", async () => {
    const { cat } = get();
    const a = await cat.saveUniversity(uni(), ACTOR);
    expect((await cat.getUniversity(a.id))?.name).toBe("Contract University");
    expect((await cat.getUniversity(a.id))?.city).toBe(a.city);
    await expect(cat.saveUniversity(uni({ universityCode: a.universityCode }), ACTOR)).rejects.toMatchObject({ code: "conflict" });
    const b = await cat.saveUniversity(uni(), ACTOR);
    const p = await cat.saveProgram(prog(b.id), ACTOR);
    const { moved } = await cat.mergeUniversities(a.id, b.id, ACTOR);
    expect(moved).toBe(1);
    expect((await cat.listUniversities()).some((u) => u.id === b.id)).toBe(false);
    expect((await cat.listAllUniversities()).find((u) => u.id === b.id)?.status).toBe("inactive");
    expect((await cat.listPrograms()).find((x) => x.id === p.id)?.universityId).toBe(a.id);
  });

  it("programme + edition: draft is not public, submit, publish emits and shows, never auto-published", async () => {
    const { cat, published } = get();
    const u = await cat.saveUniversity(uni(), ACTOR);
    const p = await cat.saveProgram(prog(u.id), ACTOR);
    expect((await cat.getProgramBySlug(p.slug))?.courses).toEqual(["Statistics"]);
    expect((await cat.getProgramBySlug(p.slug))?.field).toBe("computer_science");
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const e = await cat.saveEditionDraft(edition(p.id, per.id), ACTOR);
    expect(e.reviewStatus).toBe("draft");
    expect(await cat.getEdition(e.id)).toBeNull();
    expect((await cat.searchEditions({})).items.some((v) => v.edition.id === e.id)).toBe(false);
    expect((await cat.listAllEditions()).some((v) => v.edition.id === e.id)).toBe(true);

    const sub = await cat.saveEditionDraft({ ...e, reviewStatus: "draft" }, ACTOR, { submit: true });
    expect(sub.reviewStatus).toBe("in_review");
    expect((await cat.getEditionAdmin(e.id))?.submission.submittedBy).toBe(ACTOR);
    expect(await cat.getEdition(e.id)).toBeNull();

    const pub = await cat.publishEdition(e.id, CHECKER);
    expect(pub.reviewStatus).toBe("published");
    expect(pub.needsVerification).toEqual([]);
    expect(pub.verifiedBy).toBe(CHECKER);
    expect(published).toEqual([{ id: e.id, slug: p.slug }]);

    const v = await cat.getEdition(e.id);
    expect(v?.program.slug).toBe(p.slug);
    expect(v?.university.id).toBe(u.id);
    expect(v?.edition.tuition.tuitionTotal).toEqual({ amountMinor: 30000000, currency: "SEK" });
    expect(v?.edition.tuition.applicationFee).toEqual({ amountMinor: 90000, currency: "SEK" });
    expect(v?.edition.deadlines.application?.at).toBe("2027-01-15T22:59:00.000Z");
    expect(v?.edition.requirements.languages[0]?.minOverall).toBe(6.5);
    expect(v?.edition.sources[0]?.source.url).toBe("https://cu.example.edu/ds");

    // published editions are frozen: upsert and save both refuse
    await expect(cat.upsertEdition({ ...pub }, ACTOR)).rejects.toMatchObject({ code: "conflict" });
    await expect(cat.saveEditionDraft({ ...pub }, ACTOR)).rejects.toMatchObject({ code: "conflict" });
    // upsert of a new edition never publishes, even if it claims to be published
    const e2 = await cat.upsertEdition(edition(p.id, per.id, { academicYear: 2028, reviewStatus: "published" }), ACTOR);
    expect(e2.reviewStatus).toBe("draft");
    expect(await cat.getEdition(e2.id)).toBeNull();
  });

  it("one edition per programme/year/intake; send back; status; link health; portal urls; code history", async () => {
    const { cat } = get();
    const u = await cat.saveUniversity(uni(), ACTOR);
    const p = await cat.saveProgram(prog(u.id), ACTOR);
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const e = await cat.saveEditionDraft(edition(p.id, per.id, { programCode: "OLD-1" }), ACTOR);
    await expect(cat.saveEditionDraft(edition(p.id, per.id), ACTOR)).rejects.toMatchObject({ code: "conflict" });
    await cat.saveEditionDraft({ ...e, programCode: "NEW-1" }, ACTOR, { submit: true });
    const back = await cat.sendBackEdition(e.id, CHECKER, "Fix the deadline");
    expect(back.reviewStatus).toBe("draft");
    expect((await cat.listCodeHistory(p.id)).map((h) => h.code).sort()).toEqual(["NEW-1", "OLD-1"]);
    expect((await cat.setEditionStatus(e.id, "closed", ACTOR)).status).toBe("closed");
    await cat.setLinkHealth(e.id, "broken");
    expect((await cat.getEditionAdmin(e.id))?.view.edition.portal.linkHealth).toBe("broken");
    await cat.publishEdition(e.id, CHECKER);
    // old code still resolves to the current edition
    expect((await cat.resolveEdition("OLD-1"))?.edition.id).toBe(e.id);
    expect((await cat.resolveEdition(p.slug))?.edition.id).toBe(e.id);
    const urls = await cat.buildPortalUrls(e.id);
    expect(urls?.addToBasket).toContain("HT_2027");
    expect(urls?.findOnPortal).toContain("31");
  });

  it("search filters and pagination; merge programmes keeps a redirect", async () => {
    const { cat } = get();
    const u = await cat.saveUniversity(uni({ name: "Searchable University" }), ACTOR);
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const a = await cat.saveProgram(prog(u.id, { name: "Quantum Gardening", field: "biology" }), ACTOR);
    const b = await cat.saveProgram(prog(u.id, { name: "Quantum Gardening (dup)", field: "biology" }), ACTOR);
    const ea = await cat.saveEditionDraft(edition(a.id, per.id), ACTOR);
    const eb = await cat.saveEditionDraft(edition(b.id, per.id, { academicYear: 2028 }), ACTOR);
    for (const x of [ea, eb]) await cat.publishEdition(x.id, CHECKER);
    const hits = await cat.searchEditions({ text: "quantum gardening", fields: ["biology"], universityIds: [u.id], status: ["open"] });
    expect(hits.items.map((h) => h.edition.id).sort()).toEqual([ea.id, eb.id].sort());
    expect((await cat.searchEditions({ text: "quantum", tuitionMaxMinor: 1000, currency: "SEK" })).items).toHaveLength(0);
    const page1 = await cat.searchEditions({ text: "quantum" }, { limit: 1 });
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).not.toBeNull();
    const m = await cat.mergePrograms(a.id, b.id, ACTOR);
    expect(m).toMatchObject({ editionsMoved: 1, redirectSlug: b.slug });
    expect((await cat.getProgramBySlug(b.slug))?.id).toBe(a.id);
    expect((await cat.listEditionsForProgram(a.id)).map((e) => e.academicYear)).toEqual([2027, 2028]);
  });

  it("search: same order, totals, pages and filter rules in every implementation", async () => {
    const { cat, env } = get();
    const tag = `zebrafin${randomUUID().slice(0, 6)}`;
    const inDays = (n: number) => dl(new Date(Date.now() + n * 86_400_000).toISOString());
    const alpha = await cat.saveUniversity(uni({ name: `Alpha ${tag}`, city: "Umxea" }), ACTOR);
    const zeta = await cat.saveUniversity(uni({ name: `Zeta ${tag}`, city: "Um_ea" }), ACTOR);
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const mk = async (universityId: string, name: string, p: Partial<Program>, e: Partial<ProgramEdition>) => {
      const pr = await cat.saveProgram(prog(universityId, { name, ...p }), ACTOR);
      const ed = await cat.saveEditionDraft(edition(pr.id, per.id, e), ACTOR);
      await cat.publishEdition(ed.id, CHECKER);
      return ed.id;
    };
    const one = await mk(alpha.id, "One", { field: "physics" }, { deadlines: { application: inDays(10) }, tuition: { tuitionTotal: { amountMinor: 100_000, currency: "SEK" }, euFree: true } });
    const two = await mk(alpha.id, "Two", {}, { deadlines: { application: inDays(100) }, tuition: { tuitionTotal: { amountMinor: 100_000, currency: "EUR" }, euFree: true } });
    const under = await mk(zeta.id, "Night a_b", {}, { deadlines: { application: inDays(10) }, tuition: { tuitionTotal: { amountMinor: 900_000, currency: "SEK" }, euFree: true } });
    const plain = await mk(zeta.id, "Night axb", {}, { deadlines: {}, tuition: { euFree: true } });
    const ids = async (f: Parameters<CatalogService["searchEditions"]>[0], page?: { cursor?: string; limit?: number }) => { const r = await cat.searchEditions({ text: tag, ...f }, page); return { ids: r.items.map((v) => v.edition.id), next: r.nextCursor, total: r.total }; };

    expect(await ids({})).toEqual({ ids: [one, two, under, plain], next: null, total: 4 });
    expect(await ids({}, { limit: 3 })).toEqual({ ids: [one, two, under], next: "3", total: 4 });
    expect(await ids({}, { limit: 3, cursor: "3" })).toEqual({ ids: [plain], next: null, total: 4 });
    expect(await ids({ city: "um_ea" })).toMatchObject({ ids: [under, plain], total: 2 });
    expect(await ids({ fields: ["physics"] })).toMatchObject({ ids: [one], total: 1 });
    expect(await ids({ level: "secondary" })).toMatchObject({ ids: [], total: 0 });
    // Tuition ceiling: over the cap or in another currency is out; an edition with no total stays in.
    expect(await ids({ tuitionMaxMinor: 500_000, currency: "SEK" })).toMatchObject({ ids: [one, plain], total: 2 });
    expect(await ids({ tuitionMaxMinor: 500_000, currency: "SEK" }, { limit: 1, cursor: "1" })).toEqual({ ids: [plain], next: null, total: 2 });
    // Deadline window: needs a deadline, in the future, inside the window.
    expect(await ids({ deadlineWithinDays: 30 })).toMatchObject({ ids: [one, under], total: 2 });
    // "_" and "%" in the search text are literal characters, not wildcards.
    expect((await cat.searchEditions({ text: "night a_b", universityIds: [zeta.id] })).items.map((v) => v.edition.id)).toEqual([under]);
    expect((await cat.searchEditions({ text: "night a%", universityIds: [zeta.id] })).items).toHaveLength(0);

    if (env.name.startsWith("prisma")) {
      // The contract has one field per programme (the first stored one): a programme stored with two is found by its first only.
      const row = await pgEnv!.client.programEdition.findUniqueOrThrow({ where: { id: one }, select: { programId: true } });
      await pgEnv!.client.program.update({ where: { id: row.programId }, data: { fields: ["chemistry", "physics"] } });
      expect(await ids({ fields: ["physics"] })).toMatchObject({ ids: [], total: 0 });
      expect(await ids({ fields: ["chemistry"] })).toMatchObject({ ids: [one], total: 1 });
    }
  });

  it("portal templates are versioned and drive URLs", async () => {
    const { cat } = get();
    const t0 = await cat.getPortalTemplates();
    const t1 = await cat.savePortalTemplates({ addToBasket: "https://p.example/add?c={period_code}&p={program_code}", search: "https://p.example/s?i={period_id}&q={program_code}", listingCrawl: "https://p.example/l?i={period_id}" }, ACTOR);
    expect(t1.version).toBe(t0.version + 1);
    expect((await cat.getPortalTemplates()).addToBasket).toContain("p.example");
  });

  it("scholarships: draft hidden, publish, links with sources, public reads", async () => {
    const { cat } = get();
    const u = await cat.saveUniversity(uni(), ACTOR);
    const p = await cat.saveProgram(prog(u.id), ACTOR);
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const pe = await cat.saveEditionDraft(edition(p.id, per.id), ACTOR);
    await cat.publishEdition(pe.id, CHECKER);
    const s = sch();
    const se = await cat.saveScholarship(s, sed(s.id), ACTOR);
    expect(se.reviewStatus).toBe("draft");
    expect(await cat.getScholarshipEdition(se.id)).toBeNull();
    const admin = await cat.getScholarshipEditionAdmin(se.id);
    expect(admin?.scholarship.funderMission).toBe("Open minds");
    expect(admin?.scholarship.kind).toBe("si");
    expect(admin?.edition.requirements.essayPrompts[0]?.prompt).toBe("Why us?");
    expect(admin?.edition.requirements.eligibility[0]).toMatchObject({ kind: "nationality", include: ["NG"] });
    expect(admin?.edition.requirements.deadlines.submission?.at).toBe("2027-02-20T22:59:00.000Z");
    expect(admin?.edition.requirements.unknownFields).toEqual(["renewal"]);
    await expect(cat.addScholarshipLinks([{ scholarshipEditionId: se.id, programEditionId: pe.id, scope: "list", source: undefined as never }], ACTOR)).rejects.toMatchObject({ code: "validation_failed" });
    expect(await cat.addScholarshipLinks([{ scholarshipEditionId: se.id, programEditionId: pe.id, scope: "list", source: { url: "https://fund.example.org/si.pdf", page: 4, quote: "Nordtest University: Data Science" } }], ACTOR)).toBe(1);
    expect(await cat.addScholarshipLinks([{ scholarshipEditionId: se.id, programEditionId: pe.id, scope: "list", source: { url: "https://fund.example.org/si.pdf" } }], ACTOR)).toBe(0);
    expect(await cat.listScholarshipsForEdition(pe.id)).toHaveLength(0);
    await cat.publishScholarshipEdition(se.id, ACTOR);
    const got = await cat.getScholarshipEdition(se.id);
    expect(got?.scholarship.slug).toBe(s.slug);
    const forEdition = await cat.listScholarshipsForEdition(pe.id);
    expect(forEdition).toHaveLength(1);
    expect(forEdition[0]?.link).toMatchObject({ scope: "list", source: { url: "https://fund.example.org/si.pdf", page: 4 } });
    expect((await cat.listScholarshipLinks({ programEditionId: pe.id })).length).toBe(1);
    expect((await cat.listScholarships()).some((x) => x.id === s.id)).toBe(true);
    await expect(cat.saveScholarship(s, { ...sed(s.id), id: se.id }, ACTOR)).rejects.toMatchObject({ code: "conflict" });
    await cat.archiveScholarshipEdition(se.id);
    expect(await cat.getScholarshipEdition(se.id)).toBeNull();
    expect((await cat.listScholarshipEditions()).some((x) => x.id === se.id)).toBe(false);
  });

  it("bulk draft writes skip published editions", async () => {
    const { cat } = get();
    const u = await cat.saveUniversity(uni(), ACTOR);
    const p = await cat.saveProgram(prog(u.id), ACTOR);
    const per = await cat.saveAdmissionPeriod(period(), ACTOR);
    const pub = await cat.saveEditionDraft(edition(p.id, per.id), ACTOR);
    await cat.publishEdition(pub.id, CHECKER);
    const n = await cat.saveEditionDrafts([{ ...pub, reviewStatus: "published" }, edition(p.id, per.id, { academicYear: 2029, reviewStatus: "published" })], ACTOR);
    expect(n).toBe(1);
    expect((await cat.getEdition(pub.id))?.edition.reviewStatus).toBe("published");
    expect((await cat.listAllEditions()).filter((v) => v.edition.programId === p.id && v.edition.academicYear === 2029)[0]?.edition.reviewStatus).toBe("draft");
  });
});
