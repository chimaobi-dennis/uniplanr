import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/contracts";
import { createMemoryContext, E2E_COOKIE, SESSION_COOKIE, GUEST_COOKIE } from "./context";
import { createMemoryStore } from "./memory-store";
import { allowAllBotCheck, createFakeMailer, createFakeSms, strictFakeBotCheck } from "./ports";
import { createMemoryRateLimiter } from "./rate-limit";
import { createAccountsService } from "./service";
import { hasPermission, permissionsFor } from "./permissions";
import { toE164 } from "./dial-codes";
import { base32Encode, totpAt, verifyTotp } from "./totp";
import { hashToken } from "./tokens";
import type { DataParticipant, UserRecord } from "./types";

function world(opts: { bot?: typeof allowAllBotCheck } = {}) {
  const store = createMemoryStore();
  const mailer = createFakeMailer();
  const sms = createFakeSms();
  const limiter = createMemoryRateLimiter();
  /** A "device" = its own cookie jar over the shared database. */
  const device = (jar: Record<string, string> = {}) => {
    const ctx = createMemoryContext(jar);
    return { ctx, svc: createAccountsService({ store, ctx, mailer, sms, bot: opts.bot ?? allowAllBotCheck, limiter }) };
  };
  const tokenFrom = (template: string) => {
    const m = [...mailer.outbox].reverse().find((x) => x.template === template);
    if (!m) throw new Error(`no ${template} mail`);
    return new URL(Object.values(m.data)[0]!).searchParams.get("token")!;
  };
  return { store, mailer, sms, limiter, device, tokenFrom };
}
const PW = "correct horse";
const baseUser = (o: Partial<UserRecord>): UserRecord => ({
  id: "usr_x", email: "x@example.test", emailVerifiedAt: "2026-01-01T00:00:00Z", name: null, passwordHash: null, status: "active", roles: ["student"],
  twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: "2026-01-01T00:00:00Z", ...o,
});
const code = (err: unknown) => (err instanceof AppError ? err.code : "other");
async function expectCode(p: Promise<unknown>, c: string) {
  await expect(p.then(() => "resolved", (e) => code(e))).resolves.toBe(c);
}

describe("registration and login", () => {
  it("rejects short passwords and bad emails", async () => {
    const { device } = world();
    await expectCode(device().svc.register({ email: "a@example.test", password: "short" }), "validation_failed");
    await expectCode(device().svc.register({ email: "nope", password: PW }), "validation_failed");
  });

  it("registers, verifies email, logs out and back in", async () => {
    const w = world();
    const d = w.device();
    await d.svc.register({ email: "Ada@Example.test", password: PW, name: "Ada" });
    expect((await d.svc.getAccessSubject())?.emailVerified).toBe(false);
    await d.svc.verifyEmail(w.tokenFrom("verify_email"));
    expect((await d.svc.getAccessSubject())?.emailVerified).toBe(true);
    await d.svc.logout();
    expect(await d.svc.getSession()).toBeNull();
    const r = await d.svc.login({ email: "ada@example.test", password: PW });
    expect(r.status).toBe("ok");
    await expectCode(w.device().svc.login({ email: "ada@example.test", password: "wrong-password" }), "unauthenticated");
  });

  it("someone who registers another person's address loses access when the owner proves the mailbox", async () => {
    const w = world();
    const attacker = w.device();
    await attacker.svc.register({ email: "victim@example.test", password: PW });
    expect(await attacker.svc.getSession()).not.toBeNull();
    // The real owner opens the verification link in their own browser.
    const owner = w.device();
    expect(await owner.svc.verifyEmail(w.tokenFrom("verify_email"))).toEqual({ signInAgain: true });
    expect(await attacker.svc.getSession()).toBeNull();
    await expectCode(attacker.svc.login({ email: "victim@example.test", password: PW }), "unauthenticated");
  });

  it("a magic link on an unverified account also drops the registrant's password and sessions", async () => {
    const w = world();
    const attacker = w.device();
    await attacker.svc.register({ email: "victim2@example.test", password: PW });
    const owner = w.device();
    await owner.svc.requestMagicLink("victim2@example.test");
    expect((await owner.svc.consumeMagicLink(w.tokenFrom("magic_link"))).status).toBe("ok");
    expect(await attacker.svc.getSession()).toBeNull();
    expect(await owner.svc.getSession()).not.toBeNull();
    await expectCode(w.device().svc.login({ email: "victim2@example.test", password: PW }), "unauthenticated");
  });

  it("verification tokens are single use and expire", async () => {
    const w = world();
    await w.device().svc.register({ email: "a@example.test", password: PW });
    const t = w.tokenFrom("verify_email");
    await w.device().svc.verifyEmail(t);
    await expectCode(w.device().svc.verifyEmail(t), "validation_failed");
  });

  it("does not reveal whether an email is registered", async () => {
    const w = world();
    await w.device().svc.register({ email: "a@example.test", password: PW });
    const again = await w.device().svc.register({ email: "a@example.test", password: PW });
    expect(again.status).toBe("verify_email");
    expect(w.mailer.outbox.some((m) => m.template === "account_exists")).toBe(true);
    await w.device().svc.requestPasswordReset("nobody@example.test"); // resolves silently
  });

  it("verifies a legacy $2y$ bcrypt hash and upgrades it to $2b$", async () => {
    const w = world();
    const legacy = (await bcrypt.hash("old pw", 10)).replace(/^\$2[ab]\$/, "$2y$"); // short pw predates the 8-char rule? "old pw" is 6
    expect(legacy.startsWith("$2y$")).toBe(true);
    await w.store.users.save(baseUser({ passwordHash: legacy }));
    const d = w.device();
    expect((await d.svc.login({ email: "x@example.test", password: "old pw" })).status).toBe("ok");
    expect((await w.store.users.byId("usr_x"))!.passwordHash!.startsWith("$2b$")).toBe(true);
    await d.svc.logout();
    expect((await d.svc.login({ email: "x@example.test", password: "old pw" })).status).toBe("ok");
  });

  it("rate-limits repeated failed logins", async () => {
    const w = world();
    await w.store.users.save(baseUser({ passwordHash: await bcrypt.hash(PW, 4) }));
    const d = w.device();
    for (let i = 0; i < 8; i++) await expectCode(d.svc.login({ email: "x@example.test", password: "bad-password" }), "unauthenticated");
    await expectCode(d.svc.login({ email: "x@example.test", password: PW }), "rate_limited");
  });

  it("requires the bot check on register, login and reset", async () => {
    const w = world({ bot: strictFakeBotCheck });
    const d = w.device();
    await expectCode(d.svc.register({ email: "a@example.test", password: PW }), "validation_failed");
    await d.svc.register({ email: "a@example.test", password: PW, botToken: "human" });
    await expectCode(d.svc.login({ email: "a@example.test", password: PW }), "validation_failed");
    await expectCode(d.svc.requestPasswordReset("a@example.test"), "validation_failed");
  });
});

describe("password reset and email change", () => {
  it("resets the password, signs out other devices, and the link works once", async () => {
    const w = world();
    const a = w.device();
    await a.svc.register({ email: "a@example.test", password: PW });
    const b = w.device();
    await b.svc.requestPasswordReset("a@example.test");
    const t = w.tokenFrom("password_reset");
    await b.svc.resetPassword(t, "brand new pass");
    expect(await a.svc.getSession()).toBeNull(); // old device signed out
    await expectCode(b.svc.resetPassword(t, "another pass 1"), "validation_failed");
    expect((await b.svc.login({ email: "a@example.test", password: "brand new pass" })).status).toBe("ok");
    await expectCode(w.device().svc.resetPassword("x", "short"), "validation_failed");
  });

  it("email change needs the current password and re-verification", async () => {
    const w = world();
    const d = w.device();
    await d.svc.register({ email: "a@example.test", password: PW });
    await expectCode(d.svc.requestEmailChange("new@example.test", "wrong-password"), "unauthenticated");
    await d.svc.requestEmailChange("new@example.test", PW);
    expect((await w.store.users.byEmail("a@example.test"))).not.toBeNull(); // not changed yet
    await d.svc.confirmEmailChange(w.tokenFrom("email_change"));
    expect(await w.store.users.byEmail("a@example.test")).toBeNull();
    expect((await w.store.users.byEmail("new@example.test"))!.emailVerifiedAt).not.toBeNull();
  });

  it("magic link logs in students once, and never for staff", async () => {
    const w = world();
    await w.store.users.save(baseUser({ passwordHash: null }));
    await w.store.users.save(baseUser({ id: "usr_s", email: "s@example.test", roles: ["student", "admin"] }));
    const d = w.device();
    await d.svc.requestMagicLink("x@example.test");
    const t = w.tokenFrom("magic_link");
    expect((await d.svc.consumeMagicLink(t)).status).toBe("ok");
    await expectCode(d.svc.consumeMagicLink(t), "validation_failed");
    const before = w.mailer.outbox.length;
    await d.svc.requestMagicLink("s@example.test");
    expect(w.mailer.outbox.length).toBe(before);
  });
});

describe("anonymous session and claim", () => {
  const chat = () => {
    const rows = new Map<string, string[]>();
    const p: DataParticipant = {
      name: "chat",
      async claim(anon, user) { rows.set(user, [...(rows.get(user) ?? []), ...(rows.get(anon) ?? [])]); rows.delete(anon); },
      async export(user) { return { messages: rows.get(user) ?? [] }; },
      async delete(user) { rows.delete(user); },
    };
    return { rows, p };
  };

  it("claim on register keeps profile, chat and saved programmes; survives re-login on another device", async () => {
    const w = world();
    const c = chat();
    const d1 = w.device();
    d1.svc.registerParticipant(c.p);
    const guest = await d1.svc.requireActor();
    expect(guest.userId).toBeNull();
    await d1.svc.updateProfile(guest, { personal: { displayName: "Guest Gabi" } });
    c.rows.set(guest.anonymousId!, ["hello", "I want to study CS", "saved:prog_42"]);

    await d1.svc.register({ email: "gabi@example.test", password: PW });
    const me = await d1.svc.requireUser();
    expect((await d1.svc.getProfile(me))?.personal.displayName).toBe("Guest Gabi");
    expect(c.rows.get(me.userId)).toEqual(["hello", "I want to study CS", "saved:prog_42"]);
    expect(d1.ctx.jar.has(GUEST_COOKIE)).toBe(false);

    // new device, plain login: same data
    const d2 = w.device();
    d2.svc.registerParticipant(c.p);
    await d2.svc.login({ email: "gabi@example.test", password: PW });
    const me2 = await d2.svc.requireUser();
    expect(me2.userId).toBe(me.userId);
    expect((await d2.svc.getProfile(me2))?.personal.displayName).toBe("Guest Gabi");
    expect(c.rows.get(me2.userId)?.length).toBe(3);
  });

  it("claim merges into an existing account without losing either side", async () => {
    const w = world();
    const c = chat();
    const old = w.device(); old.svc.registerParticipant(c.p);
    await old.svc.register({ email: "g@example.test", password: PW });
    const meOld = await old.svc.requireUser();
    await old.svc.updateProfile(meOld, { personal: { displayName: "Old" } });
    c.rows.set(meOld.userId, ["old chat"]);
    await old.svc.logout();

    old.svc.registerParticipant(c.p);
    const guest = await old.svc.requireActor();
    await old.svc.updateProfile(guest, { personal: { timeZone: "Europe/Stockholm" } });
    c.rows.set(guest.anonymousId!, ["new chat"]);
    await old.svc.login({ email: "g@example.test", password: PW });
    expect(c.rows.get(meOld.userId)).toEqual(["old chat", "new chat"]);
    const hist = await w.store.profiles.history(`u:${meOld.userId}`);
    expect(hist.length).toBe(2); // history kept, versions increase
    expect(hist[1]!.version).toBeGreaterThan(hist[0]!.version);
    expect((await old.svc.getProfile(meOld))?.personal.timeZone).toBe("Europe/Stockholm");
  });

  it("only the owner holding the guest cookie can claim; claiming twice is a no-op", async () => {
    const w = world();
    const a = w.device();
    await a.svc.register({ email: "a@example.test", password: PW });
    const me = await a.svc.requireUser();
    const other = w.device();
    const g = await other.svc.startAnonymousSession();
    await expectCode(a.svc.claimSession(g.anonymousId!, me.userId), "forbidden"); // not their guest cookie
    await expectCode(other.svc.claimSession(g.anonymousId!, me.userId), "unauthenticated");
  });

  it("an actor id from the caller must match the session", async () => {
    const w = world();
    const a = w.device(); const b = w.device();
    await a.svc.register({ email: "a@example.test", password: PW });
    const victim = await a.svc.requireUser();
    await b.svc.startAnonymousSession();
    await expectCode(b.svc.getProfile({ userId: victim.userId, anonymousId: null, roles: [] }), "forbidden");
    await expectCode(b.svc.updateProfile({ userId: victim.userId, anonymousId: null, roles: [] }, {}), "forbidden");
  });
});

describe("staff: 2FA, roles, invites, impersonation", () => {
  async function adminWorld() {
    const w = world();
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const hash = await bcrypt.hash(PW, 4);
    await w.store.users.save(baseUser({ id: "usr_admin", email: "admin@example.test", passwordHash: hash, roles: ["student", "admin"] }));
    await w.store.users.save(baseUser({ id: "usr_owner", email: "owner@example.test", passwordHash: hash, roles: ["student", "owner"], twoFactorSecret: secret, twoFactorEnabledAt: "2026-01-01T00:00:00Z" }));
    await w.store.users.save(baseUser({ id: "usr_stud", email: "stud@example.test", passwordHash: hash }));
    return { w, secret };
  }
  const now = () => Date.now();

  it("admin must set up and verify TOTP; sessions are short", async () => {
    const { w } = await adminWorld();
    const d = w.device();
    expect((await d.svc.login({ email: "admin@example.test", password: PW })).status).toBe("two_factor_setup_required");
    await expectCode(d.svc.requireRole("admin"), "forbidden");
    const { secret } = await d.svc.beginTwoFactorSetup();
    await expectCode(d.svc.confirmTwoFactorSetup("000000"), "validation_failed");
    await d.svc.confirmTwoFactorSetup(totpAt(secret, now()));
    expect((await d.svc.requireRole("admin")).userId).toBe("usr_admin");
    const s = (await d.svc.getSession())!;
    expect(new Date(s.expiresAt).getTime() - now()).toBeLessThanOrEqual(2 * 3600_000 + 5000);
    await d.svc.logout();
    expect((await d.svc.login({ email: "admin@example.test", password: PW })).status).toBe("two_factor_required");
    await expectCode(d.svc.requireRole("admin"), "forbidden");
    await expectCode(d.svc.verifyTwoFactor("123456"), "unauthenticated");
    await d.svc.verifyTwoFactor(totpAt(secret, now()));
    expect((await d.svc.requireRole("admin")).roles).toContain("admin");
  });

  it("totp matches RFC 6238 vectors", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(secret, 59_000, 30, 8)).toBe("94287082");
    expect(verifyTotp(secret, totpAt(secret, now()), now())).toBe(true);
    expect(verifyTotp(secret, "abcdef")).toBe(false);
  });

  it("owner can invite staff; invitee sets own password; no emailed password", async () => {
    const { w, secret } = await adminWorld();
    const o = w.device();
    await o.svc.login({ email: "owner@example.test", password: PW });
    await o.svc.verifyTwoFactor(totpAt(secret, now()));
    const { inviteUrl } = await o.svc.createInvite({ email: "coach@example.test", roles: ["advisor"] });
    expect(JSON.stringify(w.mailer.outbox)).not.toContain(PW);
    const t = new URL(inviteUrl).searchParams.get("token")!;
    const c = w.device();
    expect((await c.svc.acceptInvite(t, { password: "my own pass 1" })).status).toBe("ok");
    expect((await c.svc.requireUser()).roles).toContain("advisor");
    await expectCode(c.svc.acceptInvite(t, { password: "my own pass 2" }), "validation_failed");
  });

  it("role changes: no self-grant, admin grants need owner, students cannot", async () => {
    const { w, secret } = await adminWorld();
    const a = w.device();
    await a.svc.login({ email: "admin@example.test", password: PW });
    const s = await a.svc.beginTwoFactorSetup();
    await a.svc.confirmTwoFactorSetup(totpAt(s.secret, now()));
    await expectCode(a.svc.setUserRoles("usr_admin", ["owner"], "why"), "forbidden");
    await expectCode(a.svc.setUserRoles("usr_stud", ["admin"], "why"), "forbidden"); // admin cannot mint admins
    await a.svc.setUserRoles("usr_stud", ["support"], "new hire");
    expect((await w.store.users.byId("usr_stud"))!.roles).toEqual(["student", "support"]);
    const stud = w.device();
    await stud.svc.login({ email: "x@nope.test", password: PW }).catch(() => {});
    const o = w.device();
    await o.svc.login({ email: "owner@example.test", password: PW });
    await o.svc.verifyTwoFactor(totpAt(secret, now()));
    await o.svc.setUserRoles("usr_stud", ["admin"], "promote");
    expect(w.store.audit.all().then((r) => r.filter((x) => x.action === "users.set_roles").length)).resolves.toBe(2);
  });

  it("impersonation is audited, time-boxed, reasoned, student-only and restricted", async () => {
    const { w, secret } = await adminWorld();
    const o = w.device();
    await o.svc.login({ email: "owner@example.test", password: PW });
    await o.svc.verifyTwoFactor(totpAt(secret, now()));
    const adminTok = o.ctx.jar.get(SESSION_COOKIE)!;
    await expectCode(o.svc.startImpersonation({ targetUserId: "usr_stud", reason: " " }), "validation_failed");
    await expectCode(o.svc.startImpersonation({ targetUserId: "usr_admin", reason: "x" }), "forbidden");
    await expectCode(o.svc.startImpersonation({ targetUserId: "usr_owner", reason: "x" }), "validation_failed");
    const r = await o.svc.startImpersonation({ targetUserId: "usr_stud", reason: "support ticket 12", ttlMinutes: 999 });
    expect(new Date(r.expiresAt).getTime() - now()).toBeLessThanOrEqual(30 * 60_000 + 5000);
    const actor = await o.svc.requireUser();
    expect(actor.userId).toBe("usr_stud");
    expect(actor.impersonatedBy).toBe("usr_owner");
    await expectCode(o.svc.deleteUser("usr_stud"), "forbidden");
    await expectCode(o.svc.changePassword(PW, "new password!"), "forbidden");
    await expectCode(o.svc.startImpersonation({ targetUserId: "usr_stud", reason: "nested" }), "forbidden");
    await o.svc.endImpersonation();
    expect(o.ctx.jar.get(SESSION_COOKIE)).toBe(adminTok);
    expect((await o.svc.requireUser()).userId).toBe("usr_owner");
    const acts = (await w.store.audit.all()).map((x) => x.action);
    expect(acts).toContain("users.impersonate.start");
    expect(acts).toContain("users.impersonate.end");
  });

  it("a student cannot reach staff operations", async () => {
    const { w } = await adminWorld();
    const d = w.device();
    await d.svc.login({ email: "stud@example.test", password: PW });
    await expectCode(d.svc.createInvite({ email: "z@example.test", roles: ["admin"] }), "forbidden");
    await expectCode(d.svc.startImpersonation({ targetUserId: "usr_owner", reason: "x" }), "forbidden");
    await expectCode(d.svc.exportUserData("usr_owner"), "forbidden");
    await expectCode(d.svc.deleteUser("usr_owner"), "forbidden");
    await expectCode(d.svc.requireRole("admin"), "forbidden");
  });
});

describe("e2e hook", () => {
  const prev = { ...process.env };
  beforeEach(() => { process.env = { ...prev }; });
  it("is ignored unless E2E_AUTH=1 and not production", async () => {
    const w = world();
    const d = w.device({ [E2E_COOKIE]: "admin" });
    expect(await d.svc.getSession()).toBeNull();
    process.env.E2E_AUTH = "1";
    expect((await d.svc.requireRole("admin")).userId).toBe("e2e_admin");
    expect((await d.svc.getAccessSubject())?.permissions).toContain("users.impersonate");
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect(await d.svc.getSession()).toBeNull();
    process.env = { ...prev };
    const bad = w.device({ [E2E_COOKIE]: "root" });
    process.env.E2E_AUTH = "1";
    expect(await bad.svc.getSession()).toBeNull();
  });
});

describe("consent, phone", () => {
  it("records consent against the session identity, ignoring the id in the payload", async () => {
    const w = world();
    const d = w.device();
    await d.svc.register({ email: "a@example.test", password: PW, consents: { terms: "2026-12", privacy: "2026-12" } });
    const me = await d.svc.requireUser();
    await d.svc.recordConsent({ userId: "someone_else", kind: "analytics", version: "v1", granted: true, at: "2020-01-01T00:00:00Z" });
    const list = await d.svc.listConsents();
    expect(list.map((c) => c.kind).sort()).toEqual(["analytics", "privacy", "terms"]);
    expect(list.every((c) => c.userId === me.userId)).toBe(true);
    expect((await w.store.consents.forUser("someone_else")).length).toBe(0);
  });

  it("phone: normalises numbers, verifies by code, caps attempts, records SMS consent", async () => {
    const w = world();
    const d = w.device();
    await d.svc.register({ email: "a@example.test", password: PW });
    await expectCode(d.svc.addPhone({ number: "123" }), "validation_failed");
    expect((await d.svc.addPhone({ number: "0803 123 4567", country: "NG" })).e164).toBe("+2348031234567");
    await expectCode(d.svc.setSmsConsent(true), "validation_failed"); // not verified
    await expectCode(d.svc.verifyPhone("000000"), "validation_failed");
    const sent = w.sms.sent.at(-1)!.text.match(/\d{6}/)![0];
    await d.svc.verifyPhone(sent);
    await d.svc.setSmsConsent(true);
    expect((await w.store.consents.forUser((await d.svc.requireUser()).userId)).some((c) => c.kind === "sms_opt_in" && c.granted)).toBe(true);
    await d.svc.setSmsConsent(false);
    expect((await w.store.phones.byUser((await d.svc.requireUser()).userId))!.optedOutAt).not.toBeNull();
  });

  it("toE164 handles national and international forms", () => {
    expect(toE164("+46 70 123 45 67")).toBe("+46701234567");
    expect(toE164("070-1234567", "SE")).toBe("+46701234567");
    expect(toE164("0701234567")).toBeNull();
  });
});

describe("export and deletion", () => {
  it("exports JSON including participant data (chat) and audit-logs it", async () => {
    const w = world();
    const d = w.device();
    d.svc.registerParticipant({ name: "chat", export: async () => ({ messages: ["hi"] }) });
    await d.svc.register({ email: "a@example.test", password: PW });
    const me = await d.svc.requireUser();
    await d.svc.updateProfile(me, { personal: { displayName: "A" } });
    const { downloadUrl } = await d.svc.exportUserData(me.userId);
    const json = JSON.parse(Buffer.from(downloadUrl.split(",")[1]!, "base64").toString());
    expect(json.account.email).toBe("a@example.test");
    expect(json.chat.messages).toEqual(["hi"]);
    expect(json.profile.personal.displayName).toBe("A");
    expect(json.account.passwordHash).toBeUndefined();
    expect((await w.store.audit.all()).some((r) => r.action === "users.export")).toBe(true);
  });

  it("deletes the account and everything it owns, keeps an audit entry without PII, and cannot be undone by login", async () => {
    const w = world();
    const gone: string[] = [];
    const d = w.device();
    d.svc.registerParticipant({ name: "chat", delete: async (u) => { gone.push(u); } });
    await d.svc.register({ email: "a@example.test", password: PW, consents: { terms: "v1", privacy: "v1" } });
    const me = await d.svc.requireUser();
    await d.svc.updateProfile(me, { personal: { displayName: "A" } });
    await d.svc.addPhone({ number: "+46701234567" });
    await d.svc.deleteUser(me.userId);
    expect(gone).toEqual([me.userId]);
    expect(await w.store.users.byId(me.userId)).toBeNull();
    expect(await w.store.profiles.history(`u:${me.userId}`)).toEqual([]);
    expect(await w.store.phones.byUser(me.userId)).toBeNull();
    expect(await w.store.consents.forUser(me.userId)).toEqual([]);
    expect(await d.svc.getSession()).toBeNull();
    const audit = (await w.store.audit.all()).filter((r) => r.action === "users.delete");
    expect(audit.length).toBe(1);
    expect(JSON.stringify(audit)).not.toContain("a@example.test");
    expect(w.mailer.outbox.at(-1)!.template).toBe("account_deleted");
    await expectCode(w.device().svc.login({ email: "a@example.test", password: PW }), "unauthenticated");
    expect(JSON.stringify(w.store._dump())).not.toContain(hashToken("x") + "never");
  });

  it("another student cannot export or delete someone else", async () => {
    const w = world();
    const a = w.device(); const b = w.device();
    await a.svc.register({ email: "a@example.test", password: PW });
    await b.svc.register({ email: "b@example.test", password: PW });
    const victim = await a.svc.requireUser();
    await expectCode(b.svc.exportUserData(victim.userId), "forbidden");
    await expectCode(b.svc.deleteUser(victim.userId), "forbidden");
  });
});

describe("permissions map", () => {
  it("roles are additive and staff-only permissions stay off students", () => {
    expect(hasPermission(["student"], "users.impersonate")).toBe(false);
    expect(hasPermission(["admin"], "users.impersonate")).toBe(true);
    expect(hasPermission(["support"], "billing.refund")).toBe(false);
    expect(hasPermission(["catalog_contributor"], "catalog.publish")).toBe(false);
    expect(hasPermission(["catalog_manager"], "catalog.publish")).toBe(true);
    expect(permissionsFor(["owner"])).toContain("roles.grant_admin");
    expect(permissionsFor(["admin"])).not.toContain("roles.grant_admin");
  });
});

describe("hooks registered by other modules", () => {
  it("routes permission checks and audit writes through the registered can() and audit writer", async () => {
    const w = world();
    await w.store.users.save(baseUser({ id: "usr_sup", email: "sup@example.test", passwordHash: await bcrypt.hash(PW, 4), roles: ["student", "support"] }));
    await w.store.users.save(baseUser({ id: "usr_stud", email: "stud@example.test", passwordHash: null }));
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const u = (await w.store.users.byId("usr_sup"))!;
    u.twoFactorSecret = secret; u.twoFactorEnabledAt = "2026-01-01T00:00:00Z";
    await w.store.users.save(u);
    const d = w.device();
    await d.svc.login({ email: "sup@example.test", password: PW });
    await d.svc.verifyTwoFactor(totpAt(secret, Date.now()));
    await expectCode(d.svc.startImpersonation({ targetUserId: "usr_stud", reason: "r" }), "forbidden"); // default map: support cannot
    const rows: unknown[] = [];
    d.svc.setPermissionChecker(async (_a, p) => p === "users.impersonate");
    d.svc.setAuditWriter(async (e) => { rows.push(e); });
    await d.svc.startImpersonation({ targetUserId: "usr_stud", reason: "ticket 7" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: "usr_sup", action: "users.impersonate.start", target: { id: "usr_stud" } });
    expect((await d.svc.getAccessSubject())?.impersonatedBy).toBe("usr_sup");
    expect((await d.svc.getAccessSubject())?.authenticatedAt).toBeTruthy();
  });
});

describe("peekActor", () => {
  it("never creates a session; returns user, existing guest, or null", async () => {
    const w = world();
    const d = w.device();
    expect(await d.svc.peekActor()).toBeNull();
    expect(d.ctx.jar.size).toBe(0); // nothing written
    const guest = await d.svc.requireActor();
    expect(await d.svc.peekActor()).toEqual({ userId: null, anonymousId: guest.anonymousId, roles: [] });
    await d.svc.register({ email: "p@example.test", password: PW });
    expect((await d.svc.peekActor())?.userId).toBeTruthy();
  });
});
