import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { GuideSchema } from "@/contracts/guide";
import { createGuidesReal, type GuidesRealApi } from "./real";
import { SqlGuideRepository } from "./pg-guides";
import { SqlTemplateRepository } from "./pg-templates";
import { uuidFor } from "./ids";
import type { SqlDb } from "./sql";

const U = "00000000-0000-4000-8000-000000000001";
const PROFILE = "00000000-0000-4000-8000-000000000002";
const E1 = "00000000-0000-4000-8000-0000000000e1";
const E2 = "00000000-0000-4000-8000-0000000000e2";
const TZ = "Europe/Stockholm";
const dl = (at: string) => ({ at, timeZone: TZ });

function adapter(pg: PGlite): SqlDb {
  return {
    async query(sql, params = []) { return (await pg.query(sql, params as never[])).rows as never; },
    async exec(sql, params = []) { await pg.query(sql, params as never[]); },
  };
}

let pg: PGlite, sql: SqlDb, api: GuidesRealApi;
const features: Record<string, boolean | number> = { scholarshipMatching: false };
let clock = new Date("2027-01-01T10:00:00Z");

const view = (id: string, application: string) => ({
  edition: { id, deadlines: { application: dl(application), documents: dl("2027-02-01T22:59:00.000Z"), reply: dl("2027-04-01T21:59:00.000Z") } },
  program: { id: `p-${id}` }, university: { id: `u-${id}`, country: "SE", timeZone: TZ },
}) as never;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec("CREATE SCHEMA uniplanr; SET search_path = uniplanr;");
  for (const f of ["20261222000000_init", "20261222000100_constraints"]) await pg.exec(readFileSync(`prisma/migrations/${f}/migration.sql`, "utf8"));
  sql = adapter(pg);
  await sql.exec(`INSERT INTO app_user (id,email,updated_at) VALUES ($1::uuid,'student@example.test',now())`, [U]);
  await sql.exec(`INSERT INTO student_profile (id,user_id,version,data) VALUES ($1::uuid,$2::uuid,1,$3::jsonb)`, [PROFILE, U, JSON.stringify({ personal: { nationality: "NG", timeZone: "Africa/Lagos" }, academic: { languageTests: [] } })]);
  await sql.exec(`INSERT INTO country (code,name) VALUES ('SE','Sweden') ON CONFLICT DO NOTHING`);
  await sql.exec(`INSERT INTO university (id,slug,name,country_code,updated_at) VALUES ($1::uuid,'u1','Uni One','SE',now())`, [uuidFor("u")]);
  await sql.exec(`INSERT INTO admission_period (id,portal_period_id,portal_code,label,term,academic_year,updated_at) VALUES ($1::uuid,'30','HT_2027','Autumn 2027','autumn',2027,now())`, [uuidFor("ap")]);
  for (const [i, id] of [E1, E2].entries()) {
    await sql.exec(`INSERT INTO program (id,slug,university_id,name,normalised_name,updated_at) VALUES ($1::uuid,$2,$3::uuid,'P','p',now())`, [uuidFor("prog", String(i)), `p${i}`, uuidFor("u")]);
    await sql.exec(`INSERT INTO program_edition (id,program_id,academic_year,intake_term,updated_at) VALUES ($1::uuid,$2::uuid,2027,'autumn',now())`, [id, uuidFor("prog", String(i))]);
  }
  api = createGuidesReal({
    sql, now: () => clock,
    catalog: { getEdition: async (id) => view(id, id === E1 ? "2027-01-15T22:59:00.000Z" : "2027-01-20T22:59:00.000Z"), getScholarshipEdition: async () => null },
    billing: { getEntitlements: async () => ({ features: features as never }) },
  });
});

describe("guides on the real schema (PGlite)", () => {
  it("seeds 4 tracks and 21 templates, idempotently", async () => {
    await api.ready;
    const t = new SqlTemplateRepository(sql);
    expect((await t.listTracks()).map((x) => x.key)).toEqual(["admission", "scholarships", "visa", "pre-arrival"]);
    const live = await t.listLive();
    expect(live.length).toBe(21);
    expect(await api.seed()).toMatchObject({ skipped: true });
    expect((await t.listLive()).length).toBe(21);
  });

  let guide: Awaited<ReturnType<GuidesRealApi["createGuide"]>>;
  it("saveTrack creates a draft track, unique by key, keeping status on update", async () => {
    const base = { id: "11111111-1111-4111-8111-111111111111", key: "housing", name: "Housing", order: 9, gating: { requiresAcceptedOffer: false }, scope: { level: "global", mode: "add" }, status: "published" } as never;
    const saved = await api.saveTrack(base, "admin");
    expect(saved.status).toBe("draft");
    await api.saveTrack({ ...(base as object), name: "Housing & stay" } as never, "admin");
    const hs = (await api.listTracks()).filter((x) => x.key === "housing");
    expect(hs).toHaveLength(1);
    expect(hs[0].name).toBe("Housing & stay");
  });

  it("creates a contract-valid guide persisted in tables, gating scholarships on the entitlement", async () => {
    const profile = { id: PROFILE, userId: U, anonymousId: null, version: 1, personal: { nationality: "NG", timeZone: "Africa/Lagos" }, academic: { coursework: [], languageTests: [] }, preferences: { desiredDegreeType: "master", interestKeywords: [], desiredFields: [], studyEnvironments: [] }, updatedAt: clock.toISOString() };
    guide = await api.createGuide(profile as never, [E1, E2]);
    expect(() => GuideSchema.parse(guide)).not.toThrow();
    const keys = guide.steps.map((s) => s.templateKey);
    expect(keys).toContain("adm.add-to-basket");
    expect(keys.some((k) => k.startsWith("sch."))).toBe(false);
    expect(keys.some((k) => k.startsWith("visa."))).toBe(false);
    const n = (await sql.query<{ c: number }>(`SELECT count(*)::int AS c FROM guide_step`))[0].c;
    expect(n).toBe(guide.steps.length);
    const basket = guide.steps.find((s) => s.templateKey === "adm.add-to-basket" && s.context.programEditionId === E1)!;
    expect(basket.due).toMatchObject({ at: "2027-01-01T22:59:00.000Z", timeZone: TZ });
    expect(await api.getGuide({ userId: U, anonymousId: null })).toMatchObject({ id: guide.id });
  });

  it("completes steps (dependencies enforced), survives a reload from the DB", async () => {
    const find = (g: typeof guide, key: string) => g.steps.find((s) => s.templateKey === key)!;
    await expect(api.completeStep(guide.id, find(guide, "adm.pick-programmes").id)).rejects.toThrow(/Waiting/);
    let g = await api.completeStep(guide.id, find(guide, "adm.create-portal-account").id);
    g = await api.completeStep(g.id, find(g, "adm.pick-programmes").id);
    const reloaded = (await api.getGuide({ userId: U, anonymousId: null }))!;
    expect(find(reloaded, "adm.pick-programmes").status).toBe("completed");
    expect(find(reloaded, "adm.create-portal-account").completedAt).toBeTruthy();
    guide = reloaded;
  });

  it("ranking, decision and accepting an offer unlock visa and pre-arrival for that edition", async () => {
    let g = await api.setRanking(guide.id, [E2, E1]);
    expect(g.programs.find((p) => p.programEditionId === E2)!.rank).toBe(1);
    g = await api.recordOutcome(g.id, E1, "admitted");
    g = await api.recordOutcome(g.id, E2, "rejected");
    g = await api.acceptOffer(g.id, E1);
    const visa = g.steps.filter((s) => s.trackKey === "visa");
    expect(visa.length).toBeGreaterThan(0);
    expect(visa.every((s) => s.context.programEditionId === E1)).toBe(true);
    expect(g.programs.filter((p) => p.accepted).map((p) => p.programEditionId)).toEqual([E1]);
    guide = g;
  });

  it("visa appointment writes an event row and exposes the event date", async () => {
    const find = (g: typeof guide, key: string) => g.steps.find((s) => s.templateKey === key)!;
    let g = guide;
    for (const k of ["visa.check-permit", "visa.gather-documents", "visa.apply"]) g = await api.completeStep(g.id, find(g, k).id);
    g = await api.completeStep(g.id, find(g, "visa.appointment").id, { date: "2027-05-10", time: "09:30", place: "Embassy", timeZone: "Africa/Lagos" });
    const ev = await sql.query<{ kind: string; starts_at: Date; time_zone: string }>(`SELECT kind, starts_at, time_zone FROM guide_event`);
    expect(ev).toHaveLength(1);
    expect(ev[0].kind).toBe("visa_appointment");
    expect(ev[0].starts_at.toISOString()).toBe("2027-05-10T08:30:00.000Z");
    guide = g;
  });

  it("selection lock after the round deadline", async () => {
    clock = new Date("2027-01-16T00:00:00Z");
    await expect(api.addProgramme(guide.id, E1)).resolves.toBeTruthy(); // already selected: no-op
    await expect(api.setRanking(guide.id, [E1, E2])).rejects.toThrow(/locked/);
    clock = new Date("2027-01-01T10:00:00Z");
  });

  it("template impact and publishing a new version updates open steps only", async () => {
    const t = new SqlTemplateRepository(sql);
    const head = (await t.listHeads()).find((x) => x.key === "adm.submit")!;
    await api.saveDraft({ ...head, title: "Submit on the portal (edited)" }, "admin");
    const imp = await api.impact(head.id);
    expect(imp).toMatchObject({ fromVersion: 1, toVersion: 2 });
    expect(imp.stepsToUpdate).toBeGreaterThanOrEqual(1);
    const done = guide.steps.filter((s) => s.status === "completed").map((s) => s.id);
    await api.publishVersion(head.id, { addToExistingPlans: true }, "admin");
    const after = (await api.getGuide({ userId: U, anonymousId: null }))!;
    const submit = after.steps.find((s) => s.templateKey === "adm.submit")!;
    expect(submit.templateVersion).toBe(2);
    expect(submit.title).toContain("edited");
    for (const id of done) expect(after.steps.find((s) => s.id === id)!.status).toBe("completed");
    const versions = await sql.query(`SELECT version FROM step_template_version WHERE template_id=$1::uuid ORDER BY version`, [head.id]);
    expect(versions).toHaveLength(2);
  });

  it("reminder feed: deadlines between two instants", async () => {
    const list = await api.listDeadlinesBetween("2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z");
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((d) => d.status === "pending")).toBe(true);
  });
});

describe("repositories", () => {
  it("SqlGuideRepository rejects a guide for an unknown user (FK)", async () => {
    const repo = new SqlGuideRepository(sql, new SqlTemplateRepository(sql));
    await expect(repo.save({ id: "00000000-0000-4000-8000-0000000000ff", userId: "00000000-0000-4000-8000-0000000000aa", facts: {}, programmes: [], scholarshipIds: [], steps: [], events: [], gatedTracks: [], suggestAlternatives: false, createdAt: "", updatedAt: "" })).rejects.toThrow();
  });
});

