/**
 * Seeds (or promotes) the owner account. Credentials come from the environment at run time and are never written anywhere:
 *   OWNER_EMAIL=... OWNER_PASSWORD=... DATABASE_URL=... npx tsx src/modules/accounts/cli/seed-owner.ts
 * Optional: OWNER_NAME, OWNER_RESET_PASSWORD=1 (replace the password of an existing account).
 * The owner then signs in at /login and sets up the authenticator app (staff roles require 2FA).
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { seedOwner } from "../owner";
import { createPrismaStore } from "../prisma-store";
import { createAesSecretBox, noSecretBox } from "../secret-box";
import { hashPassword } from "../password";

async function main() {
  const email = process.env.OWNER_EMAIL, password = process.env.OWNER_PASSWORD;
  if (!email) throw new Error("OWNER_EMAIL is required");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema: "uniplanr" }) });
  try {
    // Password-only recovery: updates just the password hash and never opens the two-factor secret, so it works even when this machine's
    // CRYPTO_MASTER_KEY is not the key the site used (OWNER_PASSWORD_ONLY=1 with OWNER_RESET_PASSWORD=1).
    if (process.env.OWNER_PASSWORD_ONLY === "1") {
      if (!password || password.length < 8) throw new Error("OWNER_PASSWORD of at least 8 characters is required");
      const e = email.trim().toLowerCase();
      const passwordHash = await hashPassword(password);
      const found = await db.user.findFirst({ where: { email: { equals: e, mode: "insensitive" } }, select: { id: true } });
      if (found) {
        await db.user.update({ where: { id: found.id }, data: { passwordHash } });
        console.log(`password updated for ${e} (${found.id})`);
        return;
      }
      // No account yet: create an owner without touching any encrypted column (2FA is set up at first sign-in on the site).
      const roles = await db.role.findMany({ where: { key: { in: ["student", "owner"] } }, select: { id: true, key: true } });
      if (roles.length < 2) throw new Error("The student and owner roles are missing: run the seed first");
      const made = await db.user.create({
        data: { email: e, passwordHash, status: "active", emailVerifiedAt: new Date(), userRoles: { create: roles.map((r) => ({ roleId: r.id })) } },
        select: { id: true },
      });
      console.log(`created owner ${e} (${made.id})`);
      return;
    }
    const key = process.env.CRYPTO_MASTER_KEY;
    const store = createPrismaStore(db, { secretBox: key ? createAesSecretBox(key) : noSecretBox });
    const r = await seedOwner(store, { email, ...(password ? { password } : {}), ...(process.env.OWNER_NAME ? { name: process.env.OWNER_NAME } : {}), resetPassword: process.env.OWNER_RESET_PASSWORD === "1" });
    console.log(`${r.created ? "created" : "updated"} owner ${r.email} (${r.id})`);
  } finally { await db.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
