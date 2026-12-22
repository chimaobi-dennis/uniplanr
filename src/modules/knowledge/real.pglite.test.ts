import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { configureKnowledgeWith, getConfiguredKnowledge, SqlKnowledgeRepository, seedKnowledge } from "./index";

let pg: PGlite, repo: SqlKnowledgeRepository;
beforeAll(async () => {
  pg = new PGlite();
  await pg.exec("CREATE SCHEMA uniplanr; SET search_path = uniplanr;");
  for (const f of ["20261222000000_init", "20261222000100_constraints"]) await pg.exec(readFileSync(`prisma/migrations/${f}/migration.sql`, "utf8"));
  repo = new SqlKnowledgeRepository({
    async query(sql, params = []) { return (await pg.query(sql, params as never[])).rows as never; },
    async exec(sql, params = []) { await pg.query(sql, params as never[]); },
  });
});

describe("knowledge on the real schema (PGlite)", () => {
  it("seeds the bundled drafts once and round-trips every field", async () => {
    expect(await seedKnowledge(repo)).toBe(12);
    expect(await seedKnowledge(repo)).toBe(0);
    const e = await repo.get("kb-residence-permit");
    expect(e).toMatchObject({ id: "kb-residence-permit", status: "draft", sourceUrl: expect.stringContaining("migrationsverket") });
    expect(e!.appliesTo).toEqual({ countries: ["SE"], tracks: ["visa"], audiences: [] });
    expect(e!.tags).toContain("unverified");
  });
  it("configureKnowledge serves search, listEntries, publish rules and staleness from the DB", async () => {
    configureKnowledgeWith(repo, () => new Date("2026-12-22T00:00:00Z"), { autoSeed: false });
    const api = getConfiguredKnowledge();
    expect(await api.searchKnowledge("residence permit")).toEqual([]); // drafts are never cited
    expect((await api.listEntries({ status: "draft" })).length).toBe(12);
    await expect(api.publishEntry("kb-residence-permit", "admin")).rejects.toThrow(/verification date/);
    const e = (await api.getEntry("kb-residence-permit"))!;
    await api.upsertEntry({ ...e, lastVerified: "2026-12-20T00:00:00Z", tags: e.tags.filter((t) => t !== "unverified") }, "admin");
    const p = await api.publishEntry("kb-residence-permit", "admin");
    expect(p).toMatchObject({ status: "published", version: 2 });
    const hits = await api.searchKnowledge("do I need a residence permit");
    expect(hits[0]).toMatchObject({ entryId: "kb-residence-permit", stale: false });
    expect((await api.listStale()).some((s) => s.id === "kb-residence-permit")).toBe(false);
    const versions = await pg.query(`SELECT version FROM uniplanr.knowledge_entry_version ORDER BY version`);
    expect(versions.rows.length).toBeGreaterThan(12);
  });
  it("version history is read back from the database (survives a new repository instance), newest first", async () => {
    const api = getConfiguredKnowledge();
    const e = (await api.getEntry("kb-residence-permit"))!;
    await api.upsertEntry({ ...e, title: "Residence permit (edited)", body: "New text", version: e.version + 1, status: "draft" }, "admin");
    const fresh = new SqlKnowledgeRepository({
      async query(sql, params = []) { return (await pg.query(sql, params as never[])).rows as never; },
      async exec(sql, params = []) { await pg.query(sql, params as never[]); },
    });
    const vs = await fresh.versions("kb-residence-permit");
    expect(vs.map((v) => v.version)).toEqual([...vs.map((v) => v.version)].sort((a, b) => b - a));
    expect(vs[0]).toMatchObject({ version: e.version + 1, title: "Residence permit (edited)", body: "New text" });
    expect(vs.some((v) => v.version === 1)).toBe(true);
    expect(await fresh.versions("no-such-entry")).toEqual([]);
  });
});
