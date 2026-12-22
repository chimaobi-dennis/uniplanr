/**
 * Database statements and wall time per request, on the real stack. Needs the server started with UNIPLANR_QUERY_LOG=1 and its output in LOG:
 *   LOG=/path/start.log BASE=http://127.0.0.1:3217 DATABASE_URL=... npx tsx scripts/measure-queries.ts
 * Sessions are created like scripts/smoke-routes.ts (local database only).
 */
import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { seedOwner } from "../src/modules/accounts/owner";
import { createPrismaStore } from "../src/modules/accounts/prisma-store";
import { noSecretBox } from "../src/modules/accounts/secret-box";
import { hashToken, newToken } from "../src/modules/accounts/tokens";

const BASE = process.env.BASE ?? "http://127.0.0.1:3217", LOG = process.env.LOG ?? "", url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url) || !LOG) { console.error("needs a local DATABASE_URL and LOG"); process.exit(2); }
const count = () => (readFileSync(LOG, "utf8").match(/\[dbq\]/g) ?? []).length;
const ROUTES = (process.env.ROUTES ?? "/admin/dashboard,/admin/ai,/admin/ai?tab=providers,/admin/ai?tab=models,/admin/ai?tab=routes,/admin/steps,/admin/catalog,/admin/system/audit").split(",");

async function main() {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }, { schema: "uniplanr" }) });
  for (const key of ["student", "owner"]) await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, isSystem: true } });
  const store = createPrismaStore(db, { secretBox: noSecretBox });
  const id = (await seedOwner(store, { email: "measure-owner@example.test", password: "measure-pass-12345" })).id;
  const token = newToken();
  await store.sessions.save({ id: crypto.randomUUID(), userId: id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), createdAt: new Date().toISOString(), authenticatedAt: new Date().toISOString(), twoFactorVerified: true, impersonatorId: null, revokedAt: null });
  await db.$disconnect();
  for (const r of ROUTES) {
    await fetch(BASE + r, { headers: { cookie: `uniplanr-session=${token}` } }).then((x) => x.text()); // warm
    const runs: { q: number; ms: number }[] = [];
    for (let i = 0; i < 3; i++) {
      await new Promise((ok) => setTimeout(ok, 300));
      const before = count(), t0 = performance.now();
      await fetch(BASE + r, { headers: { cookie: `uniplanr-session=${token}` } }).then((x) => x.text());
      const ms = Math.round(performance.now() - t0);
      await new Promise((ok) => setTimeout(ok, 300));
      runs.push({ q: count() - before, ms });
    }
    console.log(`${r.padEnd(32)} statements ${runs.map((x) => x.q).join("/")}  ms ${runs.map((x) => x.ms).join("/")}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
