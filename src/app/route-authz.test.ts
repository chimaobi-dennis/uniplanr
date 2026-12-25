import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Route authorisation inventory. Every route handler and every server-action file must be listed here with HOW it is protected, and the
 * test checks the source really contains that protection. Adding a route or action without classifying it fails the build: the point
 * is that "who can call this?" is answered in review, not discovered later. This is a structural check, not a substitute for the
 * behavioural authz tests (admin guard, accounts, billing), which stay where they are.
 */
const SRC = path.resolve(process.cwd(), "src");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join("/");
const read = (r: string) => readFileSync(path.join(SRC, r), "utf8");
const all = walk(SRC).filter((p) => !p.endsWith(".test.ts") && !p.endsWith(".test.tsx"));

type Kind =
  | { kind: "admin-permission" }            // adminRoute(permission, ...): RBAC + audit
  | { kind: "signed-in" }                   // requires a session (requireUser / requireChatActor)
  | { kind: "signed-request"; marker: RegExp } // provider signature or signing key, verified before any work
  | { kind: "e2e-only"; delegate: string }  // 404s unless the E2E flag is on (checked in the delegate)
  | { kind: "public"; why: string };        // anyone, read-only or redirect only

const ROUTES: Record<string, Kind> = {
  "app/(admin)/admin/catalog/export/route.ts": { kind: "admin-permission" },
  "app/(admin)/admin/users/export/download/route.ts": { kind: "admin-permission" },
  "app/(student)/chats/[id]/transcript/route.ts": { kind: "signed-in" },
  "app/api/chat/route.ts": { kind: "signed-in" },
  "app/api/chat/[id]/route.ts": { kind: "signed-in" },
  "app/api/chat/[id]/transcript/route.ts": { kind: "signed-in" },
  "app/go/portal/[editionId]/out/route.ts": { kind: "signed-in" },
  "app/api/inngest/route.ts": { kind: "signed-request", marker: /serve\(/ },
  "app/api/webhooks/[provider]/route.ts": { kind: "signed-request", marker: /handlePaymentWebhook|webhooks/ },
  "app/(auth)/api/e2e/outbox/route.ts": { kind: "e2e-only", delegate: "modules/accounts" },
  "app/(auth)/api/e2e/seed-profile/route.ts": { kind: "e2e-only", delegate: "modules/accounts" },
  "app/(auth)/api/e2e/seed-user/route.ts": { kind: "e2e-only", delegate: "modules/accounts" },
  "app/(catalog)/blog/[[...path]]/route.ts": { kind: "public", why: "legacy URL redirect" },
  "app/(catalog)/forum/[[...path]]/route.ts": { kind: "public", why: "legacy URL redirect" },
  "app/(catalog)/pages/[...path]/route.ts": { kind: "public", why: "legacy URL redirect" },
  "app/(catalog)/robots.txt/route.ts": { kind: "public", why: "robots.txt" },
  "app/api/health/route.ts": { kind: "public", why: "load balancer probe; the public answer is the status word only, the full report needs a staff session with system.read and 2FA" },
};

describe("route handlers", () => {
  const found = all.filter((p) => /\/route\.ts$/.test(p)).map(rel).sort();
  it("every route.ts is classified, and no classification is stale", () => {
    expect(found).toEqual(Object.keys(ROUTES).sort());
  });
  for (const [file, k] of Object.entries(ROUTES)) {
    it(`${file} is ${k.kind}`, () => {
      const src = read(file);
      if (k.kind === "admin-permission") expect(src).toMatch(/adminRoute\(/);
      if (k.kind === "signed-in") expect(src).toMatch(/requireUser\(|requireChatActor\(/);
      if (k.kind === "signed-request") expect(src).toMatch(k.marker);
      if (k.kind === "e2e-only") { expect(src).toContain("@/" + k.delegate); expect(src).toMatch(/404|e2e[A-Z]/); }
      if (k.kind === "public") expect(k.why.length).toBeGreaterThan(5);
    });
  }
  it("the E2E helpers are inert outside E2E (the delegates refuse before doing anything)", () => {
    const e2e = all.filter((p) => /accounts\/.*e2e/i.test(rel(p)) && !p.includes("test")).map((p) => readFileSync(p, "utf8")).join("\n");
    expect(e2e).toMatch(/E2E_AUTH/);
    expect(e2e).toMatch(/NODE_ENV/); // never enabled in production
  });
  it("the webhook route verifies signatures through the shared handler (never trusts the body)", () => {
    expect(read("server/webhooks.ts")).toMatch(/SignatureError|verifyWebhook/);
  });
});

describe("layouts guard whole areas", () => {
  it("admin area: layout requires staff on every request", () => { expect(read("app/(admin)/layout.tsx")).toMatch(/requireStaff\(/); });
  it("student area: layout loads the student through requireStudent, which requires a session", () => {
    expect(read("app/(student)/layout.tsx")).toContain("loadStudent(");
    const ctx = read("app/(student)/_lib/context.ts");
    expect(ctx).toMatch(/export async function requireStudent[\s\S]*?requireUser\(\)/);
    expect(ctx).toMatch(/export async function loadStudent[\s\S]*?requireStudent\(/);
  });
  it("proxy keeps the protected prefixes redirecting when there is no session", () => {
    const p = read("proxy.ts");
    for (const prefix of ["/account", "/dashboard", "/documents", "/plan", "/settings", "/upgrade", "/admin"]) expect(p).toContain(`"${prefix}"`);
  });
});

describe("server actions", () => {
  const actionFiles = all.filter((p) => readFileSync(p, "utf8").trimStart().startsWith('"use server"')).map(rel).sort();
  const PUBLIC_ACTIONS: Record<string, string> = { "app/(auth)/actions.ts": "sign-in, registration and password reset are public by nature; each is rate limited and bot checked" };
  const exportsOf = (src: string) => src.split(/\n(?=export )/).filter((b) => /^export (async )?(function|const)/.test(b));

  it("every action file is classified", () => {
    const classified = actionFiles.filter((f) => f.startsWith("app/(admin)/") || f.startsWith("app/(student)/") || f in PUBLIC_ACTIONS);
    expect(actionFiles).toEqual(classified);
  });
  for (const f of actionFiles.filter((x) => x.startsWith("app/(admin)/"))) {
    it(`${f}: every exported action runs through the admin guard`, () => {
      const bad = exportsOf(read(f)).filter((b) => !/adminAction\(|formAction\(|runForm\(|Act\b|run\(/.test(b)).map((b) => b.slice(0, 70));
      expect(bad).toEqual([]);
      expect(read(f)).toMatch(/adminAction\(|formAction\(/);
    });
  }
  for (const f of actionFiles.filter((x) => x.startsWith("app/(student)/"))) {
    it(`${f}: every exported action identifies the caller from the session, not from arguments`, () => {
      // Direct calls, or the file's own helper (`programState`, `run`), which must itself call requireStudent/requireUser.
      const src = read(f);
      const bad = exportsOf(src).filter((b) => !/requireStudent\(|requireUser\(|programState\(|\brun\(/.test(b)).map((b) => b.slice(0, 70));
      expect(bad).toEqual([]);
      if (/programState\(/.test(src)) expect(src).toMatch(/async function programState[\s\S]*?requireStudent\(/);
      if (/\brun\(/.test(src)) expect(src).toMatch(/async function run[\s\S]*?requireUser\(/);
    });
  }
  for (const [f, why] of Object.entries(PUBLIC_ACTIONS)) it(`${f} is public: ${why}`, () => { expect(all.map(rel)).toContain(f); });
});
