import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { PrismaClient } from "@/generated/prisma/client";

/** Test helper: an in-process Postgres (PGlite) with the real schema v2 migrations applied. Never touches a live database. */
export async function createTestDb(): Promise<{ db: PrismaClient; pg: PGlite; close(): Promise<void> }> {
  const pg = new PGlite();
  const dir = join(process.cwd(), "prisma", "migrations");
  for (const m of readdirSync(dir).filter((d) => /^\d+_/.test(d)).sort()) {
    await pg.exec(readFileSync(join(dir, m, "migration.sql"), "utf8"));
  }
  const db = new PrismaClient({ adapter: new PrismaPGlite(pg) });
  const roles = ["student", "advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"];
  for (const key of roles) await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, isSystem: true } });
  return { db, pg, close: async () => { await db.$disconnect(); await pg.close(); } };
}

