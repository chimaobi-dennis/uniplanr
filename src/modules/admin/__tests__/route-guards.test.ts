import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A1: every admin page, route handler and server-action file under src/app/(admin) must call a guard.
 * This also covers WS-J2's files. layout.tsx is excluded on purpose: a layout cannot protect its pages,
 * so each page guards itself.
 */
const ROOT = join(process.cwd(), "src/app/(admin)");
const GUARD = /\b(guardPage|authorize|adminAction|adminRoute)\s*\(/;
const FILE = /(^|\/)(page\.tsx|route\.ts|actions\.ts|actions\/[^/]+\.ts)$/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n.startsWith("_") ? [] : walk(p)) : [p];
  });
}

describe("every admin route and action calls a permission guard", () => {
  const files = walk(ROOT).map((f) => relative(ROOT, f)).filter((f) => FILE.test(f));
  it("finds the admin files", () => expect(files.length).toBeGreaterThan(10));
  for (const f of files) {
    it(`${f}`, () => {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src, `${f} has no guardPage/adminAction/adminRoute call`).toMatch(GUARD);
    });
  }
  it("no admin file takes an actor or admin id from the URL or body as authority", () => {
    for (const f of files) {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src, f).not.toMatch(/(adminId|actorId|actor_id)\s*[:=]\s*(params|searchParams|fd\.get|formData\.get|await params)/);
    }
  });
  it("actions are only built with adminAction (never raw 'use server' functions)", () => {
    for (const f of files.filter((x) => x.endsWith("actions.ts"))) {
      const src = readFileSync(join(ROOT, f), "utf8");
      const exported = src.match(/export (const|async function|function) \w+/g) ?? [];
      const wrapped = src.match(/adminAction\(/g) ?? [];
      expect(wrapped.length, f).toBeGreaterThanOrEqual(exported.length);
    }
  });
});
