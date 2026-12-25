import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders, storageOrigin } from "./security-headers";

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

describe("file storage origin in connect-src (direct uploads)", () => {
  const connect = (supabaseUrl?: string, dev = false) => directive(contentSecurityPolicy({ dev, supabaseUrl }), "connect-src");
  const BASE = connect();

  it("is absent when no storage URL is configured", () => {
    expect(BASE).not.toContain("supabase");
    expect(connect("")).toBe(BASE);
    expect(connect("   ")).toBe(BASE);
  });
  it("adds only the origin, to connect-src only", () => {
    const csp = contentSecurityPolicy({ supabaseUrl: "https://abc123.supabase.co/storage/v1?x=1#frag" });
    expect(directive(csp, "connect-src")).toBe(`${BASE} https://abc123.supabase.co`);
    expect(csp.match(/abc123\.supabase\.co/g)).toHaveLength(1); // not in script-src, frame-src, form-action...
    expect(connect("https://ABC123.supabase.co/")).toBe(`${BASE} https://abc123.supabase.co`);
    expect(connect("https://user:pw@abc123.supabase.co")).toBe(`${BASE} https://abc123.supabase.co`); // credentials never copied
  });
  it("allows plain http only for a local Supabase", () => {
    expect(storageOrigin("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
    expect(storageOrigin("http://localhost:54321/")).toBe("http://localhost:54321");
    expect(storageOrigin("http://abc123.supabase.co")).toBeNull();
  });
  it("a malformed or hostile value cannot add a source or a directive", () => {
    const hostile = [
      "https://a.supabase.co; script-src *", "https://a.supabase.co;script-src-elem=*", "https://a.supabase.co script-src *", "https://a.supabase.co\nscript-src *",
      "https://a.co,https://evil.test", "https://*.supabase.co", "*", "https:", "https://", "'unsafe-inline'", "javascript:alert(1)", "data:text/plain,x", "blob:https://a.co/x",
      "ftp://a.supabase.co", "//a.supabase.co", "a.supabase.co", "not a url", "https://a.supabase.co' 'unsafe-eval", "https://[::1]:54321",
    ];
    for (const v of hostile) {
      const csp = contentSecurityPolicy({ supabaseUrl: v });
      expect(storageOrigin(v), v).toBeNull();
      expect(csp, v).toBe(contentSecurityPolicy());
    }
    expect(contentSecurityPolicy({ supabaseUrl: "https://ok.supabase.co" }).split("; ").length).toBe(contentSecurityPolicy().split("; ").length);
  });
});
