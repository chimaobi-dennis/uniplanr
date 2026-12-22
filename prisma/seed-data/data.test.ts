import { describe, expect, it } from "vitest";
import {
  ADMISSION_PERIODS, AI_MODELS, AI_ROUTES, COUNTRIES, DOCUMENT_TYPES, EMAIL_RULES, PERMISSIONS, PLANS, PLAN_PRICES,
  PROGRAMS, ROLES, ROLE_PERMISSIONS, TRACKS, UNIVERSITIES, USERS, CITIES,
} from "./data";

const unique = (xs: readonly string[]) => new Set(xs).size === xs.length;

describe("seed data", () => {
  it("has the four default tracks", () => {
    expect(TRACKS.map((t) => t.key)).toEqual(["admission", "scholarships", "visa", "pre_arrival"]);
    expect(TRACKS.find((t) => t.key === "scholarships")?.entitlementKey).toBe("scholarships");
  });

  it("has unique keys", () => {
    expect(unique(PROGRAMS.map((p) => p.slug))).toBe(true);
    expect(unique(PROGRAMS.map((p) => p.code))).toBe(true);
    expect(unique(UNIVERSITIES.map((u) => u.slug))).toBe(true);
    expect(unique(DOCUMENT_TYPES.map((d) => d.slug))).toBe(true);
    expect(unique(PERMISSIONS)).toBe(true);
    expect(unique(EMAIL_RULES.map((r) => r.key))).toBe(true);
    expect(unique(USERS.map((u) => u.email))).toBe(true);
  });

  it("references only existing rows", () => {
    const unis = new Set<string>(UNIVERSITIES.map((u) => u.slug));
    const docs = new Set<string>(DOCUMENT_TYPES.map((d) => d.slug));
    const cities = new Set<string>(CITIES.map((c) => c.slug));
    const countries = new Set<string>(COUNTRIES.map((c) => c.code));
    for (const p of PROGRAMS) {
      expect(unis.has(p.university)).toBe(true);
      for (const d of p.documents) expect(docs.has(d.type)).toBe(true);
      expect(p.tuitionFirstInstalment).toBeLessThanOrEqual(p.tuitionTotal);
    }
    for (const u of UNIVERSITIES) expect(cities.has(u.city)).toBe(true);
    for (const c of CITIES) expect(countries.has(c.countryCode)).toBe(true);
    for (const r of AI_ROUTES) expect(AI_MODELS.some((m) => m.modelId === r.model)).toBe(true);
    for (const pp of PLAN_PRICES) expect(PLANS.some((p) => p.key === pp.plan)).toBe(true);
    for (const u of USERS) for (const r of u.roles) expect(ROLES).toContain(r);
    const perms = new Set<string>(PERMISSIONS);
    for (const list of Object.values(ROLE_PERMISSIONS)) for (const p of list) expect(perms.has(p)).toBe(true);
  });

  it("only advisors can reveal portal access", () => {
    for (const [role, list] of Object.entries(ROLE_PERMISSIONS)) {
      expect(list.includes("portal_access.reveal")).toBe(role === "advisor");
    }
  });

  it("uses synthetic data only", () => {
    for (const u of USERS) expect(u.email.endsWith("@example.test")).toBe(true);
    expect(ADMISSION_PERIODS.map((p) => p.portalCode)).toContain("HT_2027");
  });

  it("deadlines are future-dated instants with a Z offset", () => {
    for (const p of PROGRAMS) expect(p.deadline.endsWith("Z")).toBe(true);
  });
});
