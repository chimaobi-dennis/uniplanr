// Test-only: a real Postgres (PGlite, in-process) behind a local socket, with the project migrations applied.
// Never touches Supabase. Used by the repository tests.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// Every migration, in order: the Prisma client selects every column of the current schema.
const MIGRATIONS = readdirSync(join(process.cwd(), "prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

export async function startTestDb(port = 54329 + Math.floor(Math.random() * 500)) {
  const pg = new PGlite();
  for (const m of MIGRATIONS) await pg.exec(readFileSync(join(process.cwd(), "prisma/migrations", m, "migration.sql"), "utf8"));
  const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1" });
  await server.start();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`, max: 1 }) });
  return {
    db,
    pg,
    async stop() {
      await db.$disconnect();
      await server.stop();
      await pg.close();
    },
  };
}
