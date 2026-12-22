// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureCatalog, getCatalog, setCatalogImpl, setContentStore } from "@/modules/catalog";
import type { ModuleDeps } from "@/server/ports";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { ISO_COUNTRIES } from "../../../prisma/seed-data/countries";

let db: Awaited<ReturnType<typeof startTestDb>>;
const prev = process.env.MODULE_CATALOG;
beforeAll(async () => {
  process.env.MODULE_CATALOG = "real";
  db = await startTestDb();
  setCatalogImpl(null); setContentStore(null);
  configureCatalog({ db: db.client, dbMode: "prisma", now: () => new Date("2027-01-01T10:00:00Z"), apis: { catalog: { getEdition: async () => null, getScholarshipEdition: async () => null }, billing: { getEntitlements: async () => ({ features: {} }) } } } as unknown as ModuleDeps);
}, 120_000);
afterAll(async () => {
  setCatalogImpl(null); setContentStore(null);
  if (prev === undefined) delete process.env.MODULE_CATALOG; else process.env.MODULE_CATALOG = prev;
  await db?.stop();
});

describe("countries on the real schema (PGlite)", () => {
  it("the data migration gives production the full ISO list with only Sweden as a study destination", async () => {
    const all = await getCatalog().listCountries();
    expect(all.length).toBe(ISO_COUNTRIES.length);
    expect(all.length).toBeGreaterThanOrEqual(249);
    expect(new Set(all.map((c) => c.code)).size).toBe(all.length);
    expect(all.find((c) => c.code === "NG")?.name).toBe("Nigeria");
    expect((await getCatalog().listStudyDestinations()).map((c) => c.code)).toEqual(["SE"]);
    expect(all.map((c) => c.name)).toEqual([...all.map((c) => c.name)].sort((a, b) => a.localeCompare(b)));
  });
  it("the migration is idempotent and never undoes what staff changed", async () => {
    await getCatalog().saveCountry({ code: "NO", name: "Norway", continent: "Europe", timezone: "Europe/Oslo", phoneCode: "+47", isStudyDestination: true }, randomUUID());
    await getCatalog().saveCountry({ code: "SE", name: "Sweden", continent: "Europe", timezone: "Europe/Stockholm", phoneCode: "+46", isStudyDestination: false }, randomUUID());
    const sql = readFileSync(path.resolve(process.cwd(), "prisma/migrations/20261222000900_countries_iso_list/migration.sql"), "utf8");
    await db.pg.exec(sql);
    const dest = (await getCatalog().listStudyDestinations()).map((c) => c.code);
    expect(dest).toContain("NO"); // kept
    expect((await getCatalog().listCountries()).length).toBe(ISO_COUNTRIES.length); // no duplicates
    // only SE is re-asserted by the migration (it is the launch destination); every other edit survives
    expect(dest.sort()).toEqual(["NO", "SE"]);
  });
  it("adding a country that is not in the list works, and the seed list has Sweden only as a destination", async () => {
    await getCatalog().saveCountry({ code: "ZZ", name: "Testland", continent: null, timezone: null, phoneCode: null, isStudyDestination: false }, randomUUID());
    expect((await getCatalog().listCountries()).some((c) => c.code === "ZZ")).toBe(true);
    expect(ISO_COUNTRIES.filter((c) => c.isStudyDestination).map((c) => c.code)).toEqual(["SE"]);
  });
});
