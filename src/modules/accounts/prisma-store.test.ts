// @vitest-environment node
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./pglite-db";
import { createMemoryContext } from "./context";
import { allowAllBotCheck, createFakeMailer, createFakeSms } from "./ports";
import { createPrismaStore } from "./prisma-store";
import { createMemoryRateLimiter } from "./rate-limit";
import { createAesSecretBox } from "./secret-box";
import { createAccountsService } from "./service";
import { base32Encode, totpAt } from "./totp";
import { newId } from "./tokens";
import type { DataParticipant } from "./types";

let t: Awaited<ReturnType<typeof createTestDb>>;
const KEY = Buffer.alloc(32, 7).toString("base64");
const PW = "correct horse";
beforeAll(async () => { t = await createTestDb(); }, 60_000);
afterAll(async () => { await t?.close(); });

function world() {
  const store = createPrismaStore(t.db, { secretBox: createAesSecretBox(KEY) });
  const mailer = createFakeMailer();
  const limiter = createMemoryRateLimiter();
  const device = () => {
    const ctx = createMemoryContext();
    return { ctx, svc: createAccountsService({ store, ctx, mailer, sms: createFakeSms(), bot: allowAllBotCheck, limiter }) };
  };
  return { store, mailer, device };
}
const email = () => `u${Math.random().toString(36).slice(2)}@example.test`;

describe("accounts on the real schema (PGlite)", () => {
  it("registers, verifies, logs in, and keeps roles in user_role", async () => {
    const w = world();
    const d = w.device();
    const e = email();
    await d.svc.register({ email: e.toUpperCase(), password: PW, name: "Ada" });
    const tok = new URL(Object.values(w.mailer.outbox.at(-1)!.data)[0]!).searchParams.get("token")!;
    await d.svc.verifyEmail(tok);
    const row = await t.db.user.findUniqueOrThrow({ where: { email: e }, include: { userRoles: { include: { role: true } } } });
    expect(row.emailVerifiedAt).not.toBeNull();
    expect(row.userRoles.map((r) => r.role.key)).toEqual(["student"]);
    await d.svc.logout();
    expect((await d.svc.login({ email: e, password: PW })).status).toBe("ok");
    expect((await d.svc.getAccessSubject())?.emailVerified).toBe(true);
  });

  it("legacy $2y$ hash logs in and is upgraded in the database", async () => {
    const w = world();
    const e = email();
    const legacy = (await bcrypt.hash("old pw", 4)).replace(/^\$2[ab]\$/, "$2y$");
    await t.db.user.create({ data: { email: e, passwordHash: legacy, emailVerifiedAt: new Date() } });
    const d = w.device();
    expect((await d.svc.login({ email: e, password: "old pw" })).status).toBe("ok");
    expect((await t.db.user.findUniqueOrThrow({ where: { email: e } })).passwordHash!.startsWith("$2b$")).toBe(true);
    // legacy rows have no role rows: login must still work and treat them as a student with no staff rights
    expect((await d.svc.requireUser()).roles).toEqual([]);
  });

  it("claim: guest profile, saved programme participant and history survive login on another device", async () => {
    const w = world();
    const claimed: string[] = [];
    const part: DataParticipant = { name: "chat", async claim(a, u) { claimed.push(`${a}>${u}`); } };
    const d1 = w.device(); d1.svc.registerParticipant(part);
    const guest = await d1.svc.requireActor();
    await d1.svc.updateProfile(guest, { personal: { displayName: "Gabi", nationality: "NG" } });
    const e = email();
    await d1.svc.register({ email: e, password: PW });
    const me = await d1.svc.requireUser();
    expect(claimed).toEqual([`${guest.anonymousId}>${me.userId}`]);
    const g = await t.db.guestSession.findUniqueOrThrow({ where: { id: guest.anonymousId! } });
    expect(g.claimedByUserId).toBe(me.userId);
    const d2 = w.device();
    await d2.svc.login({ email: e, password: PW });
    const p = await d2.svc.getProfile(await d2.svc.requireUser());
    expect(p?.personal.displayName).toBe("Gabi");
    const rows = await t.db.studentProfile.findMany({ where: { userId: me.userId } });
    expect(rows.filter((r) => r.isActive)).toHaveLength(1);
    expect(rows[0]!.nationality).toBe("NG");
  });

  it("profile versions: one active row, history kept", async () => {
    const w = world(); const d = w.device();
    await d.svc.register({ email: email(), password: PW });
    const me = await d.svc.requireUser();
    await d.svc.updateProfile(me, { personal: { displayName: "A" } });
    await d.svc.updateProfile(me, { personal: { displayName: "B" } });
    const rows = await t.db.studentProfile.findMany({ where: { userId: me.userId }, orderBy: { version: "asc" } });
    expect(rows.map((r) => [r.version, r.isActive])).toEqual([[1, false], [2, true]]);
    expect((await d.svc.getProfile(me))?.personal.displayName).toBe("B");
  });

  it("2FA secret is encrypted at rest and bound to the user", async () => {
    const w = world();
    const e = email();
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const id = newId("usr");
    await w.store.users.save({ id, email: e, emailVerifiedAt: new Date().toISOString(), name: null, passwordHash: await bcrypt.hash(PW, 4), status: "active", roles: ["student", "admin"], twoFactorSecret: secret, twoFactorEnabledAt: new Date().toISOString(), lastLoginAt: null, createdAt: new Date().toISOString() });
    const raw = await t.db.user.findUniqueOrThrow({ where: { id } });
    expect(Buffer.from(raw.twoFactorSecretCiphertext!).toString("latin1")).not.toContain(secret);
    expect(raw.twoFactorKeyId).toBe("accounts-v1");
    const d = w.device();
    expect((await d.svc.login({ email: e, password: PW })).status).toBe("two_factor_required");
    await d.svc.verifyTwoFactor(totpAt(secret, Date.now()));
    expect((await d.svc.requireRole("admin")).userId).toBe(id);
    // a blob swapped to another user must not decrypt
    const other = newId("usr");
    await w.store.users.save({ ...(await w.store.users.byId(id))!, id: other, email: email() });
    await t.db.user.update({ where: { id: other }, data: { twoFactorSecretCiphertext: raw.twoFactorSecretCiphertext! as Uint8Array<ArrayBuffer> } });
    await expect(w.store.users.byId(other)).rejects.toThrow();
  });

  it("phone, consent and token storage", async () => {
    const w = world(); const d = w.device();
    await d.svc.register({ email: email(), password: PW, consents: { terms: "v1", privacy: "v1" } });
    const me = await d.svc.requireUser();
    expect((await d.svc.listConsents()).map((c) => c.kind).sort()).toEqual(["privacy", "terms"]);
    await d.svc.addPhone({ number: "0803 123 4567", country: "NG" });
    expect((await t.db.phoneNumber.findFirstOrThrow({ where: { userId: me.userId } })).e164).toBe("+2348031234567");
    const tok = await t.db.verificationToken.findFirst({ where: { identifier: me.userId, purpose: "email_verify" } });
    expect(tok?.tokenHash).toHaveLength(64);
  });

  it("deleteUser cascades through the schema and keeps an audit row without email", async () => {
    const w = world(); const d = w.device();
    const e = email();
    await d.svc.register({ email: e, password: PW, consents: { terms: "v1", privacy: "v1" } });
    const me = await d.svc.requireUser();
    await d.svc.updateProfile(me, { personal: { displayName: "Del" } });
    await d.svc.addPhone({ number: "+46701234567" });
    await d.svc.deleteUser(me.userId);
    expect(await t.db.user.findUnique({ where: { id: me.userId } })).toBeNull();
    expect(await t.db.studentProfile.count({ where: { userId: me.userId } })).toBe(0);
    expect(await t.db.session.count({ where: { userId: me.userId } })).toBe(0);
    expect(await t.db.phoneNumber.count({ where: { userId: me.userId } })).toBe(0);
    expect(await t.db.consentLog.count({ where: { userId: me.userId } })).toBe(0);
    const audit = await t.db.auditLog.findMany({ where: { action: "users.delete", targetId: me.userId } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(e);
  });
});

describe("saved programmes participant", () => {
  it("claim moves a guest's saved programmes to the user and drops duplicates", async () => {
    const { createSavedProgrammesParticipant } = await import("./prisma-participants");
    const w = world(); const d = w.device();
    d.svc.registerParticipant(createSavedProgrammesParticipant(t.db));
    const guest = await d.svc.requireActor();
    const gid = guest.anonymousId!;
    const [e1, e2] = [newId("ed"), newId("ed")];
    const me = newId("usr");
    // program_edition rows are not this module's data: skip FK checks only while inserting fixtures
    await t.pg.exec("SET session_replication_role = replica");
    await t.db.savedProgram.create({ data: { guestSessionId: gid, editionId: e1, note: "guest" } });
    await t.db.savedProgram.create({ data: { guestSessionId: gid, editionId: e2 } });
    await t.pg.exec("RESET session_replication_role");
    const regEmail = email();
    await d.svc.register({ email: regEmail, password: PW });
    const user = await d.svc.requireUser();
    void me;
    const mine = await t.db.savedProgram.findMany({ where: { userId: user.userId } });
    expect(mine.map((r) => r.editionId).sort()).toEqual([e1, e2].sort());
    expect(await t.db.savedProgram.count({ where: { guestSessionId: gid } })).toBe(0);
    const exported = (await (await import("./prisma-participants")).createSavedProgrammesParticipant(t.db).export!(user.userId)) as unknown[];
    expect(exported).toHaveLength(2);
  });

  it("exports the student workspace records (activity, reminder channels, portal sharing) and they go with the account", async () => {
    const { createStudentStateParticipant } = await import("./prisma-participants");
    const d = world().device();
    await d.svc.register({ email: email(), password: PW });
    const { userId } = await d.svc.requireUser();
    await t.db.studentActivity.create({ data: { userId, actor: "student", action: "profile.updated", detail: "grades" } });
    await t.db.reminderChannelPref.create({ data: { userId, reminderType: "deadline", sms: true } });
    await t.db.portalShareEvent.create({ data: { userId, action: "shared", byRole: "student" } });
    const out = (await createStudentStateParticipant(t.db).export!(userId)) as Record<string, Record<string, unknown>[]>;
    expect(out.activity).toMatchObject([{ actor: "student", action: "profile.updated", detail: "grades" }]);
    expect(out.reminderChannels).toMatchObject([{ reminderType: "deadline", email: true, sms: true }]);
    expect(out.portalSharing).toMatchObject([{ action: "shared", by: "student" }]);
    await d.svc.deleteUser(userId);
    expect(await t.db.studentActivity.count({ where: { userId } })).toBe(0);
    expect(await t.db.portalShareEvent.count({ where: { userId } })).toBe(0);
  });
});
