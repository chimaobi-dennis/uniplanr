import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@/generated/prisma/client";
import type { NotificationsDb } from "../prisma-repos";

/** In-process Postgres (PGlite) with every migration applied. Never touches a real database. */
export async function createTestDb() {
  const pg = new PGlite();
  const dir = path.resolve(process.cwd(), "prisma/migrations");
  for (const d of readdirSync(dir).filter((x) => /^\d+_/.test(x)).sort()) await pg.exec(readFileSync(path.join(dir, d, "migration.sql"), "utf8"));
  const prisma = new PrismaClient({ adapter: new PrismaPGlite(pg) });
  const db = prisma as unknown as NotificationsDb;
  const user = async (email: string) => (await prisma.user.create({ data: { email, name: "Ada", timezone: "Africa/Lagos" } })).id;
  return { pg, prisma, db, user, close: async () => { await prisma.$disconnect(); await pg.close(); } };
}
