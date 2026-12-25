import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdmissionPeriod, Program, ProgramEdition, University } from "@/contracts";
/* The SQL lists are checked against the real schema: that needs the Prisma catalogue and the PGlite harness, which are catalogue internals by design. */
/* eslint-disable no-restricted-imports */
import { createCatalogPrisma } from "@/modules/catalog/prisma";
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createCatalogLists, pageOf, parsePaging, type CatalogLists, type Paging } from "../services/catalog-lists";
import { createSqlCatalogLists } from "../services/catalog-lists-sql";

describe("paging helpers", () => {
  it("reads page and pageSize from the URL and falls back on anything odd", () => {
    expect(parsePaging({})).toEqual({ page: 1, pageSize: 50 });
    expect(parsePaging({ page: "3", pageSize: "100" })).toEqual({ page: 3, pageSize: 100 });
    expect(parsePaging({ page: ["2", "9"], pageSize: "25" })).toEqual({ page: 2, pageSize: 25 });
    for (const bad of ["0", "-1", "1.5", "abc", "", "1e9999"]) expect(parsePaging({ page: bad }).page).toBe(1);
    for (const bad of ["0", "7", "100000", "abc"]) expect(parsePaging({ pageSize: bad }).pageSize).toBe(50); // only the listed sizes: nobody can ask for every row
  });
  it("slices one page, counts all, and turns a page past the end into the last page", () => {
    const all = Array.from({ length: 53 }, (_, i) => i);
    expect(pageOf(all, { page: 1, pageSize: 25 })).toMatchObject({ total: 53, page: 1, pages: 3 });
    expect(pageOf(all, { page: 3, pageSize: 25 }).items).toEqual([50, 51, 52]);
    expect(pageOf(all, { page: 99, pageSize: 25 })).toMatchObject({ page: 3, items: [50, 51, 52] });
    expect(pageOf([], { page: 4, pageSize: 25 })).toEqual({ items: [], total: 0, page: 1, pageSize: 25, pages: 1 });
  });
});

const MAKER = randomUUID(), OTHER = randomUUID(), CHECKER = randomUUID();
const noEvents = { async emitPublished() {}, async emitChanged() {}, async emitScholarshipExpired() {} };
const dl = (at: string) => ({ at, timeZone: "Europe/Stockholm", label: "Application deadline" });
const uni = (name: string, code: string, city: string): University => ({ id: randomUUID(), name, slug: `u-${randomUUID().slice(0, 8)}`, universityCode: code, country: "SE", city, timeZone: "Europe/Stockholm", partnership: false, status: "active" });
const prog = (universityId: string, name: string, over: Partial<Program> = {}): Program => ({ id: randomUUID(), slug: `p-${randomUUID().slice(0, 8)}`, universityId, name, level: "master", field: "computer_science", language: "en", keywords: [], status: "active", ...over });
const period: AdmissionPeriod = { id: randomUUID(), portalPeriodId: "771", portalPeriodCode: "HT_T1", label: "Autumn", term: "autumn", year: 2027, status: "open" };
const edition = (programId: string, code: string, over: Partial<ProgramEdition> = {}): ProgramEdition => ({
  id: randomUUID(), programId, programCode: code, academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: period.id, status: "open", reviewStatus: "draft",
  deadlines: { application: dl("2027-01-15T22:59:00.000Z") }, tuition: { euFree: true },
  requirements: { degree: { minLevel: "bachelor", acceptedFields: ["computer_science"], mandatory: true }, languages: [], prerequisites: [], documents: [], selectionCriteria: [], otherNotes: [] },
  portal: { system: "universityadmissions", periodCode: "HT_T1", periodId: "771", programCode: code, linkHealth: "unchecked" }, sources: [], needsVerification: [], ...over,
});

describe("catalogue lists: SQL pages match the in-memory reference on the real schema (PGlite)", { timeout: 120_000 }, () => {
  let env: Awaited<ReturnType<typeof startTestDb>>;
  let sql: CatalogLists, ref: CatalogLists;
  let a: University, b: University, progs: Program[], solo: Program;
  const queries: string[] = [];

  beforeAll(async () => {
    env = await startTestDb();
    const cat = createCatalogPrisma(env.client as never, { events: noEvents });
    a = await cat.saveUniversity(uni("Alpha University", "AU", "Lund"), MAKER);
    b = await cat.saveUniversity(uni("Beta 100% Institute", "BI", "Umeå"), MAKER);
    await cat.saveAdmissionPeriod(period, MAKER);
    progs = [];
    for (let i = 0; i < 30; i++) progs.push(await cat.saveProgram(prog(a.id, `Programme ${String(i).padStart(2, "0")}`), MAKER));
    solo = await cat.saveProgram(prog(b.id, "Marine Robotics", { level: "phd", status: "discontinued" }), MAKER);
    // 12 editions: 0-3 submitted by MAKER (in review), 4-7 submitted by OTHER, 8-9 published (submitted by OTHER), 10-11 closed drafts.
    for (let i = 0; i < 12; i++) {
      const who = i < 4 ? MAKER : OTHER;
      const e = await cat.saveEditionDraft(edition(progs[i]!.id, `AU-${i}`, i >= 10 ? { status: "closed" } : {}), who, { submit: i < 10 });
      if (i === 8 || i === 9) await cat.publishEdition(e.id, CHECKER);
    }
    await cat.saveEditionDraft(edition(solo.id, "BI-1"), OTHER);
    const client = env.client as unknown as { $queryRawUnsafe<T>(q: string, ...v: unknown[]): Promise<T>; $executeRawUnsafe(q: string, ...v: unknown[]): Promise<number> };
    sql = createSqlCatalogLists({
      $queryRawUnsafe: (q, ...v) => { queries.push(q); return client.$queryRawUnsafe(q, ...v); },
      $executeRawUnsafe: (q, ...v) => client.$executeRawUnsafe(q, ...v),
    });
    ref = createCatalogLists(() => cat);
  }, 120_000);
  afterAll(async () => { await env?.stop(); });

  const allPages = async <T extends { id: string }>(get: (p: Paging) => Promise<{ items: T[]; pages: number; total: number }>, pageSize: number) => {
    const first = await get({ page: 1, pageSize });
    const out = [...first.items];
    for (let n = 2; n <= first.pages; n++) out.push(...(await get({ page: n, pageSize })).items);
    return { rows: out, total: first.total, pages: first.pages };
  };

  it("programmes: every page has at most pageSize rows, the pages together are the whole list, and rows equal the reference", async () => {
    const got = await allPages((p) => sql.programmes({}, p), 25);
    const want = await allPages((p) => ref.programmes({}, p), 25);
    expect(got.total).toBe(31);
    expect(got.pages).toBe(2);
    expect((await sql.programmes({}, { page: 1, pageSize: 25 })).items).toHaveLength(25);
    expect(got.rows).toEqual(want.rows);
    expect(got.rows.find((r) => r.id === solo.id)).toMatchObject({ universityName: "Beta 100% Institute", level: "phd", status: "discontinued", field: "computer_science" });
  });
  it("the page query limits and offsets in SQL (it does not read the whole table)", async () => {
    queries.length = 0;
    await sql.programmes({}, { page: 2, pageSize: 25 });
    expect(queries).toHaveLength(2);
    expect(queries[0]).toMatch(/count\(\*\)/);
    expect(queries[1]).toMatch(/LIMIT 25 OFFSET 25/);
  });
  it("a page past the end is the last page, and an empty result is one empty page", async () => {
    expect(await sql.programmes({}, { page: 99, pageSize: 25 })).toMatchObject({ page: 2, pages: 2, total: 31 });
    expect(await sql.programmes({ q: "no such programme" }, { page: 3, pageSize: 25 })).toEqual({ items: [], total: 0, page: 1, pageSize: 25, pages: 1 });
  });
  it("search matches name, slug or university, case-insensitively, and treats % and _ as plain characters", async () => {
    const p = { page: 1, pageSize: 50 };
    for (const q of ["programme 0", "MARINE", "beta", solo.slug, "100%", "%", "_", "  alpha  "]) {
      const got = await sql.programmes({ q }, p), want = await ref.programmes({ q }, p);
      expect(got.items.map((r) => r.id), q).toEqual(want.items.map((r) => r.id));
      expect(got.total, q).toBe(want.total);
    }
    expect((await sql.programmes({ q: "100%" }, p)).total).toBe(1);
    expect((await sql.programmes({ q: "_" }, p)).total).toBe(0);
  });
  it("editions: status, review and search filters and the totals equal the reference", async () => {
    const p = { page: 1, pageSize: 50 };
    for (const f of [{}, { status: "closed" }, { review: "in_review" }, { review: "published" }, { review: "archived" }, { status: "open", review: "draft" }, { q: "au-1" }, { q: "beta" }, { q: "programme 03" }]) {
      const got = await sql.editions(f, p), want = await ref.editions(f, p);
      expect(got.total, JSON.stringify(f)).toBe(want.total);
      expect(got.items.map((r) => r.id).sort(), JSON.stringify(f)).toEqual(want.items.map((r) => r.id).sort());
    }
    const one = (await sql.editions({ q: "AU-8" }, p)).items[0]!;
    expect(one).toMatchObject({ programName: "Programme 08", universityName: "Alpha University", programCode: "AU-8", intakeTerm: "autumn", academicYear: 2027, status: "open", reviewStatus: "published" });
    expect(one.applicationDeadline?.slice(0, 10)).toBe("2027-01-15");
    expect((await ref.editions({ q: "AU-8" }, p)).items[0]).toEqual(one);
  });
  it("editions: pages do not overlap and cover everything", async () => {
    const got = await allPages((p) => sql.editions({}, p), 25);
    expect(got.total).toBe(13);
    expect(new Set(got.rows.map((r) => r.id)).size).toBe(13);
  });
  it("a contributor sees only their own submissions plus published editions", async () => {
    const p = { page: 1, pageSize: 50 };
    const got = await sql.editions({ ownOrPublishedFor: MAKER }, p), want = await ref.editions({ ownOrPublishedFor: MAKER }, p);
    expect(got.total).toBe(6); // 4 own + 2 published
    expect(got.items.map((r) => r.programCode).sort()).toEqual(["AU-0", "AU-1", "AU-2", "AU-3", "AU-8", "AU-9"]);
    expect(got.items.map((r) => r.id).sort()).toEqual(want.items.map((r) => r.id).sort());
    expect((await sql.editions({ ownOrPublishedFor: randomUUID() }, p)).total).toBe(2);
    expect((await sql.editions({ ownOrPublishedFor: "not-a-uuid'; --" }, p)).total).toBe(2);
  });
  it("universities: rows carry the programme count and equal the reference", async () => {
    const p = { page: 1, pageSize: 25 };
    const got = await sql.universities({}, p);
    expect(got).toEqual(await ref.universities({}, p));
    expect(got.items.map((u) => [u.name, u.programmes, u.city, u.universityCode])).toEqual([["Alpha University", 30, "Lund", "AU"], ["Beta 100% Institute", 1, "Umeå", "BI"]]);
    expect((await sql.universities({ q: "umeå" }, p)).items.map((u) => u.name)).toEqual(["Beta 100% Institute"]);
    expect(await sql.universityOptions()).toEqual(await ref.universityOptions());
  });
  it("counts editions that are not published yet", async () => {
    expect(await sql.unpublishedEditionCount()).toBe(11);
    expect(await ref.unpublishedEditionCount()).toBe(11);
  });
  it("merge impact names the survivor and counts what moves; unknown, equal or malformed ids give null", async () => {
    const pm = await sql.programmeMergeImpact(progs[0]!.id, progs[1]!.id);
    expect(pm).toMatchObject({ keep: { id: progs[0]!.id, name: "Programme 00" }, drop: { id: progs[1]!.id, name: "Programme 01" }, moving: 1 });
    expect(pm).toEqual(await ref.programmeMergeImpact(progs[0]!.id, progs[1]!.id));
    expect((await sql.programmeMergeImpact(progs[0]!.id, progs[20]!.id))?.moving).toBe(0);
    const um = await sql.universityMergeImpact(b.id, a.id);
    expect(um).toMatchObject({ keep: { id: b.id, name: "Beta 100% Institute" }, drop: { id: a.id, name: "Alpha University" }, moving: 30 });
    expect(um).toEqual(await ref.universityMergeImpact(b.id, a.id));
    for (const lists of [sql, ref]) {
      expect(await lists.programmeMergeImpact(progs[0]!.id, progs[0]!.id)).toBeNull();
      expect(await lists.programmeMergeImpact(progs[0]!.id, randomUUID())).toBeNull();
      expect(await lists.universityMergeImpact(a.id, "nope")).toBeNull();
      expect(await lists.universityMergeImpact("", "")).toBeNull();
    }
  });
});
