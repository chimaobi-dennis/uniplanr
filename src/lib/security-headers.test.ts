import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

const get = (h: { key: string; value: string }[], k: string) => h.find((x) => x.key === k)?.value;
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("security headers (production)", () => {
  const h = securityHeaders();
  it("sets the baseline set", () => {
    expect(get(h, "Strict-Transport-Security")).toMatch(/max-age=\d{8,}; includeSubDomains/);
    expect(get(h, "X-Content-Type-Options")).toBe("nosniff");
    expect(get(h, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(get(h, "X-Frame-Options")).toBe("DENY");
    expect(get(h, "Permissions-Policy")).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  });
  it("CSP contains the page and allows only the named third parties", () => {
    const csp = get(h, "Content-Security-Policy")!;
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "script-src")).toContain("https://challenges.cloudflare.com"); // Turnstile
    expect(directive(csp, "frame-src")).toBe("frame-src https://challenges.cloudflare.com");
    expect(directive(csp, "connect-src")).toContain("sentry.io");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(directive(csp, "connect-src")).not.toMatch(/\*(?!\.)|http:|ws:/); // no wildcard host, no plain http in production
  });
});

describe("security headers (development)", () => {
  it("allows eval and websockets for HMR, and no HSTS", () => {
    const h = securityHeaders({ dev: true });
    expect(directive(contentSecurityPolicy({ dev: true }), "script-src")).toContain("'unsafe-eval'");
    expect(get(h, "Strict-Transport-Security")).toBeUndefined();
  });
});
