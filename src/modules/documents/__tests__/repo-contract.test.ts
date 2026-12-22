import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentsRepo, ProjectRecord } from "../repo";
import { createMemoryRepo } from "../repo";
import { createPrismaRepo } from "../prisma-repo";
import { fileKey, parseFileKey } from "../file-key";

/** The same contract runs against the in-memory repo and the Prisma repo on PGlite (real Postgres engine, migrations applied). */
const iso = () => new Date().toISOString();
const meta = (o: Partial<ProjectRecord["meta"]> = {}): ProjectRecord["meta"] => ({
  slotConsumed: true, acknowledgedAiPolicy: true, tone: "warm", length: "same", interview: { questions: [{ id: "q1", text: "Why?", topic: "motivation" }], answers: [], done: false },
  folderId: null, review: null, reviewReason: null, deletedAt: null, ...o,
});

function contract(name: string, setup: () => Promise<{ repo: DocumentsRepo; user: string; target: string; close?: () => Promise<void> }>) {
  describe(`DocumentsRepo contract: ${name}`, () => {
    let repo: DocumentsRepo; let user: string; let target: string; let close: (() => Promise<void>) | undefined;
    beforeAll(async () => { ({ repo, user, target, close } = await setup()); });
    afterAll(async () => { await close?.(); });

    it("projects, versions, folders: round-trip, soft delete, find by target+type+prompt", async () => {
      const folder = { id: randomUUID(), userId: user, target: { type: "program_edition" as const, id: target }, name: "Data Science", createdAt: iso() };
      await repo.saveFolder(folder);
      const id = randomUUID();
      const rec: ProjectRecord = { project: { id, userId: user, target: { type: "program_edition", id: target }, docType: "sop", status: "checked", revisionsUsed: 2, currentVersionId: null, isAiGenerated: true, createdAt: iso(), updatedAt: iso() }, meta: meta({ folderId: folder.id, promptId: undefined }) };
      await repo.saveProject(rec);
      const got = (await repo.getProject(id))!;
      expect(got.project.status).toBe("checked"); expect(got.project.docType).toBe("sop"); expect(got.meta.folderId).toBe(folder.id); expect(got.meta.interview.questions[0]!.topic).toBe("motivation"); expect(got.meta.tone).toBe("warm");
      expect((await repo.findProject(user, `program_edition:${target}`, "sop"))!.project.id).toBe(id);
      expect(await repo.findProject(user, `program_edition:${target}`, "cv")).toBeNull();
      const v1 = { id: randomUUID(), projectId: id, number: 1, body: "Hello Åsa", wordCount: 2, createdBy: "ai" as const, createdAt: iso() };
      const v2 = { id: randomUUID(), projectId: id, number: 2, body: "Edited", wordCount: 1, createdBy: "student" as const, createdAt: iso() };
      await repo.addVersion(v2); await repo.addVersion(v1);
      expect((await repo.listVersions(id)).map((v) => [v.number, v.createdBy, v.body])).toEqual([[1, "ai", "Hello Åsa"], [2, "student", "Edited"]]);
      expect((await repo.getVersion(v1.id))!.body).toBe("Hello Åsa");
      expect((await repo.listFolders(user))[0]!.target).toEqual({ type: "program_edition", id: target });
      // soft delete + purge listing
      await repo.saveProject({ ...got, meta: { ...got.meta, deletedAt: "2026-01-01T00:00:00.000Z" } });
      expect(await repo.listProjects(user)).toEqual([]); expect((await repo.listProjects(user, { includeDeleted: true })).length).toBe(1);
      expect((await repo.listSoftDeleted("2026-06-01T00:00:00.000Z")).projects.map((p) => p.project.id)).toEqual([id]);
      expect((await repo.listSoftDeleted("2025-06-01T00:00:00.000Z")).projects).toEqual([]);
      await repo.hardDeleteProject(id);
      expect(await repo.getProject(id)).toBeNull(); expect(await repo.listVersions(id)).toEqual([]);
    });

    it("files, grants, proposals, stories, templates, types", async () => {
      const fid = randomUUID();
      await repo.saveFile({ id: fid, userId: user, folderId: null, projectId: null, docType: "transcript", name: "t.pdf", mime: "application/pdf", sizeBytes: 12, storageKey: fileKey(user, fid, null, false), contentHash: "abc", language: "en", wordCount: null, isAiGenerated: false, scan: "clean", review: "uploaded", reviewReason: null, extractedText: null, deletedAt: null, createdAt: iso() });
      const f = (await repo.getFile(fid))!;
      expect([f.docType, f.scan, f.review, f.projectId, f.isAiGenerated]).toEqual(["transcript", "clean", "uploaded", null, false]);
      await repo.saveFile({ ...f, review: "needs_changes", reviewReason: "Add pages", deletedAt: "2026-01-01T00:00:00.000Z" });
      expect((await repo.getFile(fid))!.reviewReason).toBe("Add pages");
      expect(await repo.listFiles(user)).toEqual([]); expect((await repo.listFiles(user, { includeDeleted: true })).length).toBe(1);
      expect((await repo.listSoftDeleted("2026-06-01T00:00:00.000Z")).files.map((x) => x.id)).toEqual([fid]);
      expect(parseFileKey(fileKey("u", "f", "p", true))).toEqual({ projectId: "p", ai: true });

      const adv = user; // same user id is fine for the repo contract (FKs relaxed in tests)
      const g = { id: randomUUID(), ownerId: user, advisorId: adv, projectId: null, fileId: fid, grantedAt: iso(), revokedAt: null };
      await repo.saveGrant(g); await repo.saveGrant({ ...g, revokedAt: iso() });
      expect((await repo.listGrants({ ownerId: user }))[0]!.revokedAt).not.toBeNull();

      const pid = randomUUID();
      await repo.saveProposal({ id: pid, userId: user, fileId: fid, patch: { academic: { workExperience: "2-3" } }, items: [{ path: "academic.workExperience", value: "2-3", quote: "2 years" }], status: "pending", createdAt: iso() });
      await repo.saveProposal({ ...(await repo.getProposal(pid))!, status: "confirmed" });
      const prop = (await repo.getProposal(pid))!;
      expect([prop.status, prop.fileId, prop.items[0]!.path]).toEqual(["confirmed", fid, "academic.workExperience"]);

      await repo.upsertStory({ id: randomUUID(), userId: user, topic: "motivation", text: "first", createdAt: iso(), updatedAt: iso() });
      await repo.upsertStory({ id: randomUUID(), userId: user, topic: "motivation", text: "second", createdAt: iso(), updatedAt: iso() });
      const stories = await repo.listStories(user); expect(stories.length).toBe(1); expect(stories[0]!.text).toBe("second");
      await repo.deleteStory(randomUUID(), stories[0]!.id); expect((await repo.listStories(user)).length).toBe(1); // other users cannot delete
      await repo.deleteStory(user, stories[0]!.id); expect(await repo.listStories(user)).toEqual([]);

      const seeded = await repo.listTemplates({ docType: "sop", status: "published" }); expect(seeded.length).toBeGreaterThan(0);
      await repo.saveTemplate({ id: "tpl_custom", docType: "sop", title: "Custom", language: "sv", body: "[x]", guidance: ["a"], status: "published", version: 1 });
      await repo.saveTemplate({ id: "tpl_custom", docType: "sop", title: "Custom v2", language: "sv", body: "[y]", guidance: [], status: "published", version: 2 });
      const t = (await repo.listTemplates({ docType: "sop" })).find((x) => x.id === "tpl_custom")!;
      expect([t.title, t.version, t.language]).toEqual(["Custom v2", 2, "sv"]);
      await repo.saveDocumentType({ key: "visa_letter", name: "Visa letter", instructions: "x", writable: true, uploadable: true });
      expect((await repo.listDocumentTypes()).some((d) => d.key === "visa_letter")).toBe(true);

      await repo.deleteUserData(user); expect(await repo.listGrants({ ownerId: user })).toEqual([]);
    });
  });
}

contract("memory", async () => ({ repo: createMemoryRepo(), user: randomUUID(), target: randomUUID() }));

contract("prisma on PGlite", async () => {
  const [{ PGlite }, { PrismaPGlite }, { PrismaClient }] = await Promise.all([import("@electric-sql/pglite"), import("pglite-prisma-adapter"), import("@/generated/prisma/client")]);
  const pg = new PGlite();
  for (const m of readdirSync(path.join(process.cwd(), "prisma/migrations")).filter((d) => /^\d/.test(d)).sort()) await pg.exec(readFileSync(path.join(process.cwd(), "prisma/migrations", m, "migration.sql"), "utf8"));
  await pg.exec("SET session_replication_role = replica"); // parents (users, editions) are out of scope for this contract test
  const prisma = new PrismaClient({ adapter: new PrismaPGlite(pg) });
  return { repo: createPrismaRepo(prisma), user: randomUUID(), target: randomUUID(), close: async () => { await prisma.$disconnect(); await pg.close(); } };
});
