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

async function main() {
  const email = process.env.OWNER_EMAIL, password = process.env.OWNER_PASSWORD;
  if (!email) throw new Error("OWNER_EMAIL is required");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema: "uniplanr" }) });
  try {
    const key = process.env.CRYPTO_MASTER_KEY;
    const store = createPrismaStore(db, { secretBox: key ? createAesSecretBox(key) : noSecretBox });
    const r = await seedOwner(store, { email, ...(password ? { password } : {}), ...(process.env.OWNER_NAME ? { name: process.env.OWNER_NAME } : {}), resetPassword: process.env.OWNER_RESET_PASSWORD === "1" });
    console.log(`${r.created ? "created" : "updated"} owner ${r.email} (${r.id})`);
  } finally { await db.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
