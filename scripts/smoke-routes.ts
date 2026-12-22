/**
 * Route smoke on the real stack: production build + local PGlite (scripts/dev-db.ts), MODULE_ALL=real.
 * Creates a throwaway owner and student (sessions inserted straight into the DB, so no passwords or 2FA codes are involved), crawls every
 * /admin link as the owner and the student journey as the student, and fails on any non-200 or error marker.
 *   BASE=http://127.0.0.1:3217 DATABASE_URL=... npx tsx scripts/smoke-routes.ts
 * Local only: refuses a DATABASE_URL that is not 127.0.0.1/localhost.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { seedOwner } from "../src/modules/accounts/owner";
import { createPrismaStore } from "../src/modules/accounts/prisma-store";
import { noSecretBox } from "../src/modules/accounts/secret-box";
import { hashToken, newToken } from "../src/modules/accounts/tokens";

const BASE = process.env.BASE ?? "http://127.0.0.1:3217";
const url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) { console.error("smoke-routes: refusing a non-local DATABASE_URL"); process.exit(2); }

const ERROR_MARKERS = [/Application error/i, /server-side exception/i, /Something went wrong/i, /\bdigest\b/i, /NEXT_(NOT_FOUND|HTTP_ERROR)/, /\$RX\(/, /This page couldn.t load/i, /Internal Server Error/i];

async function session(db: PrismaClient, email: string, roles: string[]): Promise<string> {
  const store = createPrismaStore(db, { secretBox: noSecretBox });
  let id: string;
  if (roles.includes("owner")) id = (await seedOwner(store, { email, password: "smoke-pass-12345", name: "Smoke Owner" })).id;
  else {
    const now = new Date().toISOString();
    id = "00000000-0000-4000-8000-0000000000a1";
    await store.users.save({ id, email, emailVerifiedAt: now, name: "Smoke Student", passwordHash: null, status: "active", roles: roles as never, twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: now });
  }
  const token = newToken();
  await store.sessions.save({ id: crypto.randomUUID(), userId: id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), createdAt: new Date().toISOString(), authenticatedAt: new Date().toISOString(), twoFactorVerified: true, impersonatorId: null, revokedAt: null });
  return token;
}

const MISSING = /00000000-0000-4000-8000-00000000dead/;
type Result = { path: string; status: number; problem?: string };
async function visit(path: string, cookie: string): Promise<{ r: Result; links: string[] }> {
  const res = await fetch(BASE + path, { headers: { cookie: `uniplanr-session=${cookie}` }, redirect: "manual" });
  const html = res.status === 200 ? await res.text() : "";
  if (process.env.DUMP === path) console.log(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " "));
  let problem: string | undefined;
  // A record that does not exist must be a clean "not found", never a server error.
  if (MISSING.test(path)) return { r: res.status === 404 || /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_REDIRECT/.test(html) || (res.status >= 300 && res.status < 400) ? { path, status: res.status } : { path, status: res.status, problem: `expected a clean not-found for a missing record; got: ${html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").slice(-500)}` }, links: [] };
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location") ?? "";
    if (/\/login/.test(loc)) problem = `bounced to ${loc}`;
    else return { r: { path, status: res.status }, links: [loc.replace(BASE, "")].filter((l) => l.startsWith("/")) };
  } else if (res.status !== 200) problem = `HTTP ${res.status}`;
  else if (!/NEXT_REDIRECT/.test(html)) for (const m of ERROR_MARKERS) if (m.test(html)) { { const i = html.search(m); problem = `page shows ${m}: ${html.slice(Math.max(0, i - 120), i + 160).replace(/\s+/g, " ")}`; } break; }
  const links = [...html.matchAll(/href="(\/[^"#?]*)(?:\?[^"]*)?"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
  return { r: problem ? { path, status: res.status, problem } : { path, status: res.status }, links };
}

async function crawl(seeds: string[], allow: RegExp, cookie: string): Promise<Result[]> {
  const seen = new Set<string>(), queue = [...seeds], out: Result[] = [];
  while (queue.length) {
    const p = queue.shift()!;
    if (seen.has(p)) continue; seen.add(p);
    const { r, links } = await visit(p, cookie);
    out.push(r);
    for (const l of links) if (allow.test(l) && !seen.has(l) && !/\/export$/.test(l)) queue.push(l);
  }
  return out;
}

async function main() {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }, { schema: "uniplanr" }) });
  for (const key of ["student", "advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"]) await db.role.upsert({ where: { key }, update: {}, create: { key, name: key, isSystem: true } });
  const owner = await session(db, "smoke-owner@example.test", ["student", "owner"]);
  const student = await session(db, "smoke-student@example.test", ["student"]);
  await db.$disconnect();

  const adminSeeds = ["/admin", "/admin/dashboard", "/admin/users", "/admin/advisors", "/admin/catalog", "/admin/universities", "/admin/ingestion", "/admin/scholarships", "/admin/steps", "/admin/knowledge", "/admin/content", "/admin/plans", "/admin/payments", "/admin/payments/providers", "/admin/email", "/admin/ai", "/admin/system", "/admin/system/audit",
    "/admin/catalog/staleness", "/admin/catalog/periods", "/admin/catalog/programmes", "/admin/catalog/import", "/admin/catalog/roll-forward", "/admin/catalog/editions/new", "/admin/advisors/bulk", "/admin/ingestion/manual", "/admin/ingestion/review", "/admin/scholarships/si", "/admin/content/document-types", "/admin/users/gdpr", "/admin/users/segments",
    ...["models", "routes", "spend", "health", "providers", "settings"].map((t) => `/admin/ai?tab=${t}`)];
  const adminResults = await crawl(adminSeeds, /^\/admin(\/|$)/, owner);
  const studentSeeds = ["/dashboard", "/start", "/chat", "/profile", "/plan", "/documents", "/saved", "/settings", "/settings/portal-access", "/inbox", "/chats", "/activity", "/advisor",
    "/plan/00000000-0000-4000-8000-00000000dead", "/plan/00000000-0000-4000-8000-00000000dead/decisions", "/plan/00000000-0000-4000-8000-00000000dead/portal", "/documents/00000000-0000-4000-8000-00000000dead", "/chat/00000000-0000-4000-8000-00000000dead"];
  const studentResults = await crawl(studentSeeds, /^\/(dashboard|start|chat|profile|plan|documents|saved|settings|inbox|chats|activity|advisor)(\/|$)/, student);

  const all = [...adminResults.map((r) => ({ ...r, who: "owner" })), ...studentResults.map((r) => ({ ...r, who: "student" }))];
  const bad = all.filter((r) => r.problem);
  for (const r of all) console.log(`${r.problem ? "FAIL" : "ok  "} ${r.who.padEnd(7)} ${r.status} ${r.path}${r.problem ? `  <- ${r.problem}` : ""}`);
  console.log(`\n${all.length} routes, ${bad.length} failing`);
  process.exit(bad.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
