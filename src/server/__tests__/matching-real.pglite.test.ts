// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Program, ProgramEdition, University } from "@/contracts";
import { configureCatalog, fixtureEditions, getCatalog, setCatalogImpl, setContentStore } from "@/modules/catalog";
import { configureMatching, createMatchingConfigured, getMatching } from "@/modules/matching";
import { fixtureProfile } from "@/modules/accounts";
import type { ModuleDeps } from "@/server/ports";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";

let db: Awaited<ReturnType<typeof startTestDb>>;
const prev = { c: process.env.MODULE_CATALOG, m: process.env.MODULE_MATCHING };
const ACTOR = randomUUID();
const editionId = randomUUID();
let deps: ModuleDeps;

beforeAll(async () => {
  process.env.MODULE_CATALOG = "real"; process.env.MODULE_MATCHING = "real";
  db = await startTestDb();
  setCatalogImpl(null); setContentStore(null);
  deps = { db: db.client, dbMode: "prisma", now: () => new Date("2027-01-01T10:00:00Z"), apis: { catalog: undefined as never }, aiRun: undefined as never } as unknown as ModuleDeps;
  configureCatalog(deps);
  deps.apis.catalog = getCatalog();
  const cat = getCatalog();
  const uni: University = { id: randomUUID(), name: "Database University", slug: "database-u", universityCode: "DBU", country: "SE", city: "Lund", website: "https://dbu.example.edu", timeZone: "Europe/Stockholm", partnership: false, status: "active" } as University;
  await cat.saveUniversity(uni, ACTOR);
  const prog = { id: randomUUID(), slug: "database-programme", universityId: uni.id, name: "Database Programme", level: "master", field: "computer_science", language: "en", credits: 120, durationMonths: 24 } as unknown as Program;
  await cat.saveProgram(prog, ACTOR);
  const period = await cat.saveAdmissionPeriod({ id: randomUUID(), portalPeriodId: "88", portalPeriodCode: "HT_DB", label: "Autumn", term: "autumn", year: 2027, status: "open" }, ACTOR);
  const dl = (at: string) => ({ at, timeZone: "Europe/Stockholm", label: "Deadline" });
  const edition: ProgramEdition = {
    id: editionId, programId: prog.id, programCode: "DB-1", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: period.id, status: "open", reviewStatus: "published",
    deadlines: { application: dl("2027-01-15T22:59:00.000Z"), documents: dl("2027-02-01T22:59:00.000Z") },
    tuition: { tuitionTotal: { amountMinor: 1000, currency: "SEK" }, euFree: true },
    requirements: { degree: { minLevel: "bachelor", acceptedFields: [], mandatory: true }, languages: [], prerequisites: [], documents: [], selectionCriteria: [], otherNotes: [] },
    portal: { system: "universityadmissions", periodCode: "HT_DB", periodId: "77", programCode: "DB-1", linkHealth: "unchecked" }, sources: [], needsVerification: [],
  };
  await cat.saveEditionDraft(edition, ACTOR);
  await db.client.programEdition.update({ where: { id: editionId }, data: { reviewStatus: "published" } });
}, 120_000);
afterAll(async () => {
  setCatalogImpl(null); setContentStore(null);
  if (prev.c === undefined) delete process.env.MODULE_CATALOG; else process.env.MODULE_CATALOG = prev.c;
  if (prev.m === undefined) delete process.env.MODULE_MATCHING; else process.env.MODULE_MATCHING = prev.m;
  delete (globalThis as Record<string, unknown>).__uniplanr_matching_deps;
  await db?.stop();
});

describe("matching reads the real catalogue", () => {
  it("an unconfigured real matching module refuses to start instead of ranking fixture programmes", () => {
    delete (globalThis as Record<string, unknown>).__uniplanr_matching_deps;
    expect(() => createMatchingConfigured()).toThrow(/not configured/);
    expect(() => getMatching()).toThrow(/not configured/);
  });
  it("matchPrograms ranks the editions in the database and none of the fixture editions", async () => {
    configureMatching(deps);
    const out = await getMatching().matchPrograms(fixtureProfile, { limit: 50 });
    const ids = out.map((m) => m.programEditionId);
    expect(ids).toContain(editionId);
    for (const f of fixtureEditions) expect(ids).not.toContain(f.id);
  });
});
