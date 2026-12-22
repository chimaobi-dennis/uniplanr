/* eslint-disable no-restricted-imports -- test-only: drives the accounts service on the production client stack, which needs its internals (store, secret box, TOTP) */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createMemoryContext } from "@/modules/accounts/context";
import { seedOwner } from "@/modules/accounts/owner";
import { allowAllBotCheck, createFakeMailer, createFakeSms } from "@/modules/accounts/ports";
import { createPrismaStore } from "@/modules/accounts/prisma-store";
import { createMemoryRateLimiter } from "@/modules/accounts/rate-limit";
import { createAesSecretBox } from "@/modules/accounts/secret-box";
import { createAccountsService } from "@/modules/accounts/service";
import { totpAt } from "@/modules/accounts/totp";
import { withSearchPath } from "../db";
import { homeFor, landingPath } from "@/app/(auth)/home-for";

/** The owner's first sign-in on the production client stack (PrismaClient + @prisma/adapter-pg, raw calls wrapped). Synthetic data. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
beforeAll(async () => { pg = await startTestDb(); }, 120_000);
afterAll(async () => { await pg?.stop(); });

describe("owner two-factor on the production client stack", () => {
  it("seed, sign in, set up, confirm with a TOTP, sign in again through 2FA", async () => {
    const db = withSearchPath(pg.client as never, "uniplanr") as typeof pg.client;
    for (const key of ["student", "advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"]) await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, isSystem: true } });
    const store = createPrismaStore(db, { secretBox: createAesSecretBox(Buffer.alloc(32, 11).toString("base64")) });
    const ctx = createMemoryContext(), limiter = createMemoryRateLimiter();
    const svc = () => createAccountsService({ store, ctx, mailer: createFakeMailer(), sms: createFakeSms(), bot: allowAllBotCheck, limiter });
    await seedOwner(store, { email: "owner3@example.test", password: "owner-pass-3", name: "Owner Three" });
    expect((await svc().login({ email: "owner3@example.test", password: "owner-pass-3" })).status).toBe("two_factor_setup_required");
    // Parallel renders of the setup page must all show the same key (a different key per render made the first attempt fail).
    const parallel = await Promise.all(Array.from({ length: 8 }, () => svc().beginTwoFactorSetup()));
    expect(new Set(parallel.map((r) => r.secret)).size).toBe(1);
    const begun = parallel[0]!;
    expect((await svc().beginTwoFactorSetup()).secret).toBe(begun.secret);
    // Signed in but not yet admitted: the header must not show the Admin link until 2FA is done.
    expect((await svc().whoAmI())?.twoFactorVerified).toBe(false);
    await svc().confirmTwoFactorSetup(totpAt(begun.secret, Date.now()));
    const who = await svc().whoAmI();
    expect(who).toMatchObject({ email: "owner3@example.test", name: "Owner Three", twoFactorVerified: true });
    expect(who?.roles).toContain("owner");
    expect(landingPath("/", who!.roles)).toBe("/admin/dashboard");
    await svc().logout();
    expect(await svc().whoAmI()).toBeNull(); // header shows "Sign in" again
    expect((await svc().login({ email: "owner3@example.test", password: "owner-pass-3" })).status).toBe("two_factor_required");
    const session = await svc().verifyTwoFactor(totpAt(begun.secret, Date.now()));
    expect(session.twoFactorVerified).toBe(true);
    expect(session.roles).toContain("owner");
    expect(landingPath("/", session.roles)).toBe("/admin/dashboard");
    expect((await svc().whoAmI())?.twoFactorVerified).toBe(true);
  }, 60_000);

  it("destinations: staff to the console, students to the dashboard, an explicit next wins", () => {
    expect(homeFor(["student"])).toBe("/dashboard");
    expect(homeFor(["student", "advisor"])).toBe("/admin/dashboard");
    expect(landingPath("/", ["owner"])).toBe("/admin/dashboard");
    expect(landingPath("/", ["student"])).toBe("/dashboard");
    expect(landingPath("/programs/x", ["owner"])).toBe("/programs/x");
  });
});
