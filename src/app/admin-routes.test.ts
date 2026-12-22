import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** The owner hit a 404 at /admin: every admin door must be a real page. */
const root = path.resolve(process.cwd(), "src/app/(admin)");
const page = (href: string) => path.join(root, href, "page.tsx");

describe("admin routes", () => {
  it("/admin has an index page (it redirects to the dashboard)", () => {
    expect(existsSync(page("admin"))).toBe(true);
    expect(readFileSync(page("admin"), "utf8")).toContain('redirect("/admin/dashboard")');
  });

  it("every sidebar item resolves to a real page", () => {
    const layout = readFileSync(path.join(root, "layout.tsx"), "utf8");
    const hrefs = [...layout.matchAll(/href: "(\/admin[^"]*)"/g)].map((m) => m[1]!);
    expect(hrefs.length).toBeGreaterThanOrEqual(15);
    expect(hrefs.filter((h) => !existsSync(page(h)))).toEqual([]);
  });

  it("the sidebar covers every section of the admin plan", () => {
    const layout = readFileSync(path.join(root, "layout.tsx"), "utf8");
    for (const h of ["/admin/catalog", "/admin/universities", "/admin/scholarships", "/admin/steps", "/admin/ingestion", "/admin/knowledge", "/admin/users", "/admin/ai", "/admin/payments", "/admin/plans", "/admin/content", "/admin/system/audit", "/admin/system"]) expect(layout).toContain(`"${h}"`);
    expect(layout).toContain("Sign out");
  });
});
