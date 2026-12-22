import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** In-process Postgres (PGlite) with schema v2 applied. Tests only; never a live database. */
export async function startTestDb() {
  const pg = new PGlite();
  await pg.exec('CREATE SCHEMA IF NOT EXISTS uniplanr; SET search_path = uniplanr;');
  const dir = path.resolve(process.cwd(), "prisma/migrations");
  const skipped: string[] = [];
  const migrations = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const m of migrations) {
    const sql = readFileSync(path.join(dir, m, "migration.sql"), "utf8");
    try { await pg.exec(sql); } catch (e) {
      // Supabase-only statements (roles/RLS) may not exist in PGlite: apply statement by statement and skip those.
      for (const stmt of sql.split(/;\s*\n/)) { try { await pg.exec(stmt + ";"); } catch { skipped.push(stmt.slice(0, 80)); } }
      void e;
    }
  }
  const server = new PGLiteSocketServer({ db: pg, port: 0, host: "127.0.0.1" });
  await server.start();
  const port = (server as unknown as { port: number }).port;
  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
  const [{ PrismaPg }, { PrismaClient }] = await Promise.all([import("@prisma/adapter-pg"), import("@/generated/prisma/client")]);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }, { schema: "uniplanr" }) });
  return { client, pg, skipped, async stop() { await client.$disconnect(); await server.stop(); await pg.close(); } };
}
