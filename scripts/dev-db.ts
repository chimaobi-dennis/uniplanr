/**
 * Local Postgres for development and e2e: PGlite served over a socket, the real migrations applied, synthetic seed loaded.
 * Never touches Supabase. Usage: `npx tsx scripts/dev-db.ts [--port 54329] [--data .pglite]`
 * then `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54329/postgres MODULE_ALL=real npm run dev`.
 */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "../src/generated/prisma/client";
import { seed } from "../prisma/seed";

const arg = (name: string, d: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]! : d; };
const port = Number(arg("port", "54329"));
const dataDir = arg("data", "");

async function main() {
  const pg = new PGlite(dataDir || undefined);
  await pg.exec("CREATE SCHEMA IF NOT EXISTS uniplanr; SET search_path = uniplanr;");
  const has = await pg.query<{ ok: boolean }>("select to_regclass('uniplanr.role') is not null as ok");
  const dir = path.resolve(process.cwd(), "prisma/migrations");
  if (!has.rows[0]?.ok) {
    for (const m of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
      const sql = readFileSync(path.join(dir, m, "migration.sql"), "utf8");
      try { await pg.exec(sql); } catch { for (const stmt of sql.split(/;\s*\n/)) { try { await pg.exec(stmt + ";"); } catch { /* Supabase-only statement (roles/RLS) */ } } }
    }
  }
  // Like a transaction-mode pooler: connections do not start on the uniplanr schema, so unqualified raw SQL is caught (see withSearchPath).
  await pg.exec("SET search_path = public");
  const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1", maxConnections: 8 });
  await server.start();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`, max: 1 }, { schema: "uniplanr" }) });
  if (!has.rows[0]?.ok) { await seed(db); }
  await db.$disconnect();
  console.log(`dev-db ready on 127.0.0.1:${port}`);
  process.on("SIGINT", async () => { await server.stop(); await pg.close(); process.exit(0); });
  process.on("SIGTERM", async () => { await server.stop(); await pg.close(); process.exit(0); });
}
main().catch((e) => { console.error(e); process.exit(1); });
