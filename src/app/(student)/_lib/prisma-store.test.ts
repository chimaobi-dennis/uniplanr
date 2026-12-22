import { afterEach, describe, expect, it } from "vitest";
import { createPrismaStudentPort, type StudentDb } from "./prisma-store";
import { configureStudent } from "./configure";
import { memoryPort, resetStudentPort, studentPort } from "./store";

/** Minimal in-memory stand-in for the Prisma delegates used by the port (PGlite-backed tests belong with WS-A's schema harness). */
function fakeDb() {
  const clicks: Record<string, unknown>[] = [], saved: { userId: string; editionId: string }[] = [], progs: Record<string, unknown>[] = [{ userId: "u1", editionId: "e1", rank: 1 }, { userId: "u1", editionId: "e2", rank: 2 }];
  const events: Record<string, unknown>[] = [], threads: { id: string; studentId: string }[] = [], msgs: { id: string; studentId: string; senderRole: string; body: string; createdAt: Date; readByStudentAt: Date | null }[] = [];
  const db = {
    $queryRawUnsafe: async () => [] as never, $executeRawUnsafe: async () => 0,
    portalClick: { async create({ data }) { clicks.push(data); return data; }, async findMany({ where }) { return clicks.filter((c) => c.userId === where.userId).map((c) => ({ editionId: c.editionId as string })); } },
    savedProgram: {
      async findMany({ where }) { return saved.filter((s) => s.userId === where.userId); }, async findFirst({ where }) { return saved.find((s) => s.userId === where.userId && s.editionId === where.editionId) ? { id: "x" } : null; },
      async create({ data }) { saved.push(data); }, async deleteMany({ where }) { const i = saved.findIndex((s) => s.userId === where.userId && s.editionId === where.editionId); if (i >= 0) saved.splice(i, 1); },
    },
    guideProgramme: {
      async findMany({ where }) { return progs.filter((p) => p.userId === where.guide.userId && p.addedToPortalAt).map((p) => ({ editionId: p.editionId as string })); },
      async updateMany({ where, data }) { progs.filter((p) => p.userId === where.guide.userId && p.editionId === where.editionId).forEach((p) => Object.assign(p, data)); },
    },
    guideEvent: { async create({ data }) { events.push(data); }, async findMany() { return events.map((e) => ({ kind: e.kind as string, startsAt: e.startsAt as Date, place: (e.place as string) ?? null, notes: (e.notes as string) ?? null, guideStepId: (e.guideStepId as string) ?? null })); } },
    thread: { async findFirst({ where }) { return threads.find((t) => t.studentId === where.studentId) ?? null; }, async create({ data }) { const t = { id: `t${threads.length + 1}`, studentId: data.studentId }; threads.push(t); return t; } },
    threadMessage: {
      async create({ data }) { msgs.push({ id: `m${msgs.length + 1}`, studentId: threads.find((t) => t.id === data.threadId)!.studentId, senderRole: data.senderRole, body: data.body, createdAt: new Date(msgs.length), readByStudentAt: data.readByStudentAt }); },
      async findMany({ where }) { return msgs.filter((m) => m.studentId === where.thread.studentId); },
      async count({ where }) { return msgs.filter((m) => m.studentId === where.thread.studentId && m.senderRole === "advisor" && !m.readByStudentAt).length; },
      async updateMany({ where, data }) { msgs.filter((m) => m.studentId === where.thread.studentId && m.senderRole === "advisor" && !m.readByStudentAt).forEach((m) => (m.readByStudentAt = data.readByStudentAt)); },
    },
  } as StudentDb;
  return { db, clicks, saved, progs, events, msgs };
}

afterEach(resetStudentPort);

describe("prisma student port", () => {
  it("logs portal clicks as ids only and reads them back", async () => {
    const f = fakeDb(); const p = createPrismaStudentPort(f.db);
    await p.logPortalClick("u1", { userId: "u1", editionId: "e1", mode: "search_fallback", at: "2026-12-22T00:00:00Z", from: "plan" }, "g1");
    expect(f.clicks[0]).toEqual({ editionId: "e1", userId: "u1", guideId: "g1", outcome: "fallback_search" });
    expect([...(await p.clickedEditions("u1"))]).toEqual(["e1"]);
  });
  it("confirms added programmes on guide_programme.addedToPortalAt and can undo", async () => {
    const f = fakeDb(); const p = createPrismaStudentPort(f.db, () => new Date("2026-12-22T00:00:00Z"));
    await p.setConfirmed("u1", "e1", true);
    expect([...(await p.confirmedEditions("u1"))]).toEqual(["e1"]);
    await p.setConfirmed("u1", "e1", false);
    expect((await p.confirmedEditions("u1")).size).toBe(0);
  });
  it("writes ranking, outcome and acceptance to guide_programme; no overlay", async () => {
    const f = fakeDb(); const p = createPrismaStudentPort(f.db);
    await p.setPrograms("u1", "g1", [{ programEditionId: "e2", rank: 1, outcome: "admitted", accepted: true }, { programEditionId: "e1", rank: 2, outcome: "pending", accepted: false }]);
    expect(f.progs[1]).toMatchObject({ rank: 1, outcome: "admitted", accepted: true });
    expect(f.progs[0]).toMatchObject({ rank: 2, outcome: "pending", accepted: false, acceptedAt: null });
    expect(await p.programsOverride("u1")).toBeNull();
  });
  it("toggles saved programmes", async () => {
    const p = createPrismaStudentPort(fakeDb().db);
    expect(await p.toggleSaved("u1", "e1")).toBe(true);
    expect(await p.savedEditions("u1")).toEqual(["e1"]);
    expect(await p.toggleSaved("u1", "e1")).toBe(false);
  });
  it("stores events with the student's zone and thread messages with unread counts", async () => {
    const f = fakeDb(); const p = createPrismaStudentPort(f.db);
    await p.saveEvent("u1", "g1", { eventKey: "visa_appointment", startsAt: "2027-02-10T08:30:00.000Z", place: "Embassy", timeZone: "Africa/Lagos", stepId: "s1" });
    await p.saveEvent("u1", "g1", { eventKey: "x" }); // no instant: skipped
    expect(f.events).toHaveLength(1);
    expect(f.events[0]).toMatchObject({ kind: "visa_appointment", timeZone: "Africa/Lagos", place: "Embassy" });
    await p.postStudentMessage("u1", "hello");
    f.msgs.push({ id: "adv", studentId: "u1", senderRole: "advisor", body: "hi", createdAt: new Date(5), readByStudentAt: null });
    expect(await p.unreadAdvisorCount("u1")).toBe(1);
    await p.markThreadRead("u1");
    expect(await p.unreadAdvisorCount("u1")).toBe(0);
    expect((await p.listThread("u1")).map((m) => m.from)).toEqual(["student", "advisor"]);
  });
  it("configureStudent keeps the memory fake without a db and switches to Prisma with one", () => {
    configureStudent({ db: null, now: () => new Date() });
    expect(studentPort()).toBe(memoryPort);
    process.env.MODULE_STUDENT = "fake";
    configureStudent({ db: fakeDb().db, now: () => new Date() });
    expect(studentPort()).toBe(memoryPort); // fake mode ignores a db
    process.env.MODULE_STUDENT = "real";
    configureStudent({ db: fakeDb().db, now: () => new Date() });
    expect(studentPort()).not.toBe(memoryPort);
    delete process.env.MODULE_STUDENT;
  });
});
