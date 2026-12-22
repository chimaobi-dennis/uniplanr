import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Program, ProgramEdition, University } from "@/contracts";
import { configureGuides, getConfiguredGuides } from "@/modules/guides";
import type { ModuleDeps } from "@/server/ports";
import { configureCatalog, getCatalog, getContentStore, setCatalogImpl, setContentStore } from "..";
import { startTestDb } from "./pg";

/**
 * "Restart" = drop every in-process holder and run the composition-root hooks again against the SAME database.
 * PGlite only; never a live Supabase.
 */
let db: Awaited<ReturnType<typeof startTestDb>>;
const dropGuides = () => { delete (globalThis as Record<string, unknown>).__uniplanr_guides; };
const ACTOR = randomUUID();
const prev = { catalog: process.env.MODULE_CATALOG, guides: process.env.MODULE_GUIDES };

const deps = (): ModuleDeps => ({
  db: db.client, dbMode: "prisma", now: () => new Date("2027-01-01T10:00:00Z"),
  apis: { catalog: { getEdition: async () => null, getScholarshipEdition: async () => null }, billing: { getEntitlements: async () => ({ features: {} }) } },
} as unknown as ModuleDeps);

async function restart() {
  setCatalogImpl(null); setContentStore(null); dropGuides();
  const d = deps();
  configureCatalog(d);
  configureGuides(d, { autoSeed: false });
  await getConfiguredGuides().ready;
}

beforeAll(async () => {
  process.env.MODULE_CATALOG = "real"; process.env.MODULE_GUIDES = "real";
  db = await startTestDb();
}, 120_000);
afterAll(async () => {
  setCatalogImpl(null); setContentStore(null); dropGuides();
  if (prev.catalog === undefined) delete process.env.MODULE_CATALOG; else process.env.MODULE_CATALOG = prev.catalog;
  if (prev.guides === undefined) delete process.env.MODULE_GUIDES; else process.env.MODULE_GUIDES = prev.guides;
  await db?.stop();
});

describe("admin catalogue data survives a restart (PGlite)", () => {
  it("programmes, editions, tracks and steps", async () => {
    await restart();
    const cat = getCatalog();
    const uni: University = { id: randomUUID(), name: "Restart University", slug: "restart-u", universityCode: "RU1", country: "SE", city: "Lund", website: "https://ru.example.edu", timeZone: "Europe/Stockholm", partnership: false, status: "active" };
    await cat.saveUniversity(uni, ACTOR);
    const prog: Program = { id: randomUUID(), slug: "restart-prog", universityId: uni.id, name: "Restart Programme", level: "master", field: "computer_science", language: "en", credits: 120, durationMonths: 24, studyPace: "full_time", keywords: [], status: "active", editorial: { about: "About" }, courses: [] };
    await cat.saveProgram(prog, ACTOR);
    const period = await cat.saveAdmissionPeriod({ id: randomUUID(), portalPeriodId: "77", portalPeriodCode: "HT_RS", label: "Autumn", term: "autumn", year: 2027, status: "open" }, ACTOR);
    const dl = (at: string) => ({ at, timeZone: "Europe/Stockholm", label: "Deadline" });
    const edition: ProgramEdition = {
      id: randomUUID(), programId: prog.id, programCode: "RS-1", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: period.id, status: "open", reviewStatus: "draft",
      deadlines: { application: dl("2027-01-15T22:59:00.000Z"), documents: dl("2027-02-01T22:59:00.000Z") },
      tuition: { tuitionTotal: { amountMinor: 1000, currency: "SEK" }, euFree: true },
      requirements: { degree: { minLevel: "bachelor", acceptedFields: [], mandatory: true }, languages: [], prerequisites: [], documents: [], selectionCriteria: [], otherNotes: [] },
      portal: { system: "universityadmissions", periodCode: "HT_RS", periodId: "77", programCode: "RS-1", linkHealth: "unchecked" }, sources: [], needsVerification: [],
    };
    await cat.saveEditionDraft(edition, ACTOR);

    const guides = getConfiguredGuides();
    const track = await guides.saveTrack({ id: randomUUID(), key: "housing", name: "Housing", order: 9, gating: { requiresAcceptedOffer: false }, scope: { level: "global", mode: "add" }, status: "draft" } as never, ACTOR);
    const step = await guides.saveDraft({
      id: randomUUID(), key: "housing.find_room", trackKey: "housing", stepType: "information", title: "Find a room", blocks: [{ id: "b1", type: "richText", paragraphs: ["Start early"], bullets: [] }],
      scope: { level: "global", mode: "add" }, order: 1, version: 1, status: "draft", dependencies: [], sources: [],
    } as never, ACTOR);

    await restart();
    const cat2 = getCatalog();
    expect((await cat2.listPrograms()).find((p) => p.id === prog.id)?.name).toBe("Restart Programme");
    const view = (await cat2.listAllEditions()).find((v) => v.edition.id === edition.id);
    expect(view?.edition.programCode).toBe("RS-1");
    expect(view?.edition.reviewStatus).toBe("draft");
    const g2 = getConfiguredGuides();
    expect((await g2.listTracks()).find((t) => t.key === "housing")?.name).toBe("Housing");
    const steps = await g2.listTemplates({ trackKey: track.key });
    expect(steps.find((t) => t.key === "housing.find_room")?.title).toBe(step.title);
  }, 60_000);

  it("document types and writing templates survive a restart and reject a template for an unknown type", async () => {
    await restart();
    await getContentStore().saveDocumentType({ key: "motivation", label: "Motivation letter", wordLimit: 500, aiAssistance: "forbidden", template: "https://example.test/t" });
    await getContentStore().saveWritingTemplate({ key: "motivation_basic", title: "Basic", body: "Dear committee,", documentType: "motivation" });
    await expect(getContentStore().saveWritingTemplate({ key: "x", title: "X", body: "b", documentType: "nope" })).rejects.toMatchObject({ code: "validation_failed" });
    await restart();
    const types = await getContentStore().listDocumentTypes();
    expect(types.find((t) => t.key === "motivation")).toMatchObject({ label: "Motivation letter", wordLimit: 500, aiAssistance: "forbidden", template: "https://example.test/t" });
    expect((await getContentStore().listWritingTemplates()).find((t) => t.key === "motivation_basic")).toMatchObject({ title: "Basic", body: "Dear committee,", documentType: "motivation" });
  });

  it("blog posts and university files", async () => {
    await restart();
    const uni = (await getCatalog().listAllUniversities()).find((u) => u.slug === "restart-u")!;
    const post = { id: randomUUID(), slug: "hello-guide", title: "Hello guide for applicants", body: "Body text", category: "visa", status: "scheduled" as const, publishAt: "2027-03-01T08:00:00.000Z", imageUrl: "https://img.example/x.png", checks: ["Body under 150 words"] };
    await getContentStore().savePost(post);
    await getContentStore().savePost({ ...post, title: "Hello guide, edited", status: "published", checks: [] });
    const file = await getContentStore().addFile({ id: randomUUID(), universityId: uni.id, name: "Logo", kind: "logo", url: "https://img.example/logo.png" });

    await restart();
    const posts = await getContentStore().listPosts();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ id: post.id, title: "Hello guide, edited", category: "visa", status: "published", imageUrl: post.imageUrl, checks: [], publishAt: post.publishAt });
    expect(await getContentStore().getPost("not-a-uuid")).toBeNull();
    expect(await getContentStore().listFiles(uni.id)).toEqual([file]);
    await expect(getContentStore().savePost({ ...post, id: randomUUID() })).rejects.toMatchObject({ code: "conflict" });
  }, 60_000);
});
