// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMemoryContext } from "./context";
import { seedOwner } from "./owner";
import { createTestDb } from "./pglite-db";
import { allowAllBotCheck, createFakeMailer, createFakeSms } from "./ports";
import { createPrismaStore } from "./prisma-store";
import { createMemoryRateLimiter } from "./rate-limit";
import { createAesSecretBox } from "./secret-box";
import { totpAt } from "./totp";
import { createAccountsService } from "./service";

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); }, 60_000);
afterAll(async () => { await t?.close(); });

describe("owner seeding on the real schema", () => {
  it("creates the owner, who signs in and is sent to 2FA setup; a student signs up and stays a student", async () => {
    const store = createPrismaStore(t.db, { secretBox: createAesSecretBox(Buffer.alloc(32, 3).toString("base64")) });
    const mailer = createFakeMailer(), limiter = createMemoryRateLimiter();
    const dev = () => createAccountsService({ store, ctx: createMemoryContext(), mailer, sms: createFakeSms(), bot: allowAllBotCheck, limiter });

    const r = await seedOwner(store, { email: "Owner@Example.Test", password: "owner-pass-1", name: "Owner" });
    expect(r.created).toBe(true);
    const again = await seedOwner(store, { email: "owner@example.test", password: "different-pass" });
    expect(again).toMatchObject({ id: r.id, created: false });

    // the second call must not have replaced the password
    const owner = dev();
    expect((await owner.login({ email: "owner@example.test", password: "different-pass" }).catch(() => null))).toBeNull();
    const res = await owner.login({ email: "owner@example.test", password: "owner-pass-1" });
    expect(res.status).toBe("two_factor_setup_required");
    expect((await store.users.byEmail("owner@example.test"))?.roles).toEqual(expect.arrayContaining(["owner", "student"]));

    const student = dev();
    await student.register({ email: "stud@example.test", password: "student-pass-1", name: "Stu" });
    const token = (mailer.outbox.find((m) => m.to === "stud@example.test" && m.template === "verify_email")?.data as { token?: string } | undefined)?.token;
    if (token) await student.verifyEmail(token);
    const login = await dev().login({ email: "stud@example.test", password: "student-pass-1" });
    expect(login.status).toBe("ok");
    expect((await store.users.byEmail("stud@example.test"))?.roles).toEqual(["student"]);

    const audit = await store.audit.all();
    expect(audit.some((a) => a.action === "owner.created")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("owner-pass-1");
  });

  it("owner: sign in, set up two-factor on the Prisma store, confirm with a TOTP, then sign in again through 2FA and be admitted", async () => {
    const store = createPrismaStore(t.db, { secretBox: createAesSecretBox(Buffer.alloc(32, 5).toString("base64")) });
    const limiter = createMemoryRateLimiter();
    const ctx = createMemoryContext();
    const svc = () => createAccountsService({ store, ctx, mailer: createFakeMailer(), sms: createFakeSms(), bot: allowAllBotCheck, limiter });
    await seedOwner(store, { email: "owner2@example.test", password: "owner-pass-2", name: "Owner Two" });

    expect((await svc().login({ email: "owner2@example.test", password: "owner-pass-2" })).status).toBe("two_factor_setup_required");
    const begun = await svc().beginTwoFactorSetup();
    expect(begun.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(begun.otpauthUrl).toContain("otpauth://totp/");
    // The same secret must come back while setup is unconfirmed (a re-render or a wrong code must not change the key being scanned).
    expect((await svc().beginTwoFactorSetup()).secret).toBe(begun.secret);

    await expect(svc().confirmTwoFactorSetup("000000")).rejects.toThrow(/Incorrect code/);
    const code = totpAt(begun.secret, Date.now());
    const done = await svc().confirmTwoFactorSetup(code);
    expect(done.recoveryNote).toBeTruthy();
    expect((await store.users.byEmail("owner2@example.test"))?.twoFactorEnabledAt).toBeTruthy();

    await svc().logout();
    const again = await svc().login({ email: "owner2@example.test", password: "owner-pass-2" });
    expect(again.status).toBe("two_factor_required");
    const session = await svc().verifyTwoFactor(totpAt(begun.secret, Date.now()));
    expect(session.roles).toEqual(expect.arrayContaining(["owner"]));
    expect(session.twoFactorVerified).toBe(true);
  });

  it("a service built before the real store is configured still logs in an existing owner with 2FA (lazy store, as in createAccountsReal)", async () => {
    // Production: the accounts service is created while the store is still the in-memory one; configureAccounts() swaps in Prisma later.
    // Anything that copies the store at creation time (spreading it) keeps the empty in-memory one and every login says "Incorrect email or password".
    const prisma = createPrismaStore(t.db, { secretBox: createAesSecretBox(Buffer.alloc(32, 8).toString("base64")) });
    const { createMemoryStore } = await import("./memory-store");
    let live: unknown = createMemoryStore();
    const lazy = new Proxy({} as typeof prisma, { get: (_t, k) => (live as Record<PropertyKey, unknown>)[k] });
    const logs: string[] = [];
    const warn = console.warn; console.warn = (m: unknown) => { logs.push(String(m)); };
    const svc = createAccountsService({ store: lazy, ctx: createMemoryContext(), mailer: createFakeMailer(), sms: createFakeSms(), bot: allowAllBotCheck, limiter: createMemoryRateLimiter() });
    try {
      const r = await seedOwner(prisma, { email: "owner-lazy@example.test", password: "Lazy-pass-12345!" });
      const u = (await prisma.users.byId(r.id))!; u.twoFactorSecret = "JBSWY3DPEHPK3PXP"; u.twoFactorEnabledAt = new Date().toISOString(); await prisma.users.save(u);
      live = prisma; // configureAccounts() ran after the service was created
      expect((await svc.login({ email: "Owner-Lazy@Example.Test", password: "Lazy-pass-12345!" })).status).toBe("two_factor_required");
      // Failures are told apart in the server log (never the password, hash or email).
      await expect(svc.login({ email: "owner-lazy@example.test", password: "wrong-password-1" })).rejects.toMatchObject({ message: "Incorrect email or password" });
      await expect(svc.login({ email: "nobody@example.test", password: "whatever-pass-1" })).rejects.toMatchObject({ message: "Incorrect email or password" });
    } finally { console.warn = warn; }
    expect(logs.some((l) => l.includes('"reason":"password_mismatch"'))).toBe(true);
    expect(logs.some((l) => l.includes('"reason":"unknown_email"'))).toBe(true);
    expect(logs.join(" ")).not.toMatch(/Lazy-pass|wrong-password|owner-lazy@|nobody@/);
  }, 60_000);
});
