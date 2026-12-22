import { describe, expect, it } from "vitest";
import { StepTemplateSchema, type StepTemplate, type Track } from "@/contracts";
import { countryMatrix, isCountryScopedTrack, mapForScope, missingCountryTracks } from "../_lib/scope";

const tpl = (key: string, scope: Record<string, unknown>, extra: Record<string, unknown> = {}): StepTemplate =>
  StepTemplateSchema.parse({ id: `${key}:${JSON.stringify(scope)}`, key, trackKey: "visa", stepType: "information", title: `${key} @ ${scope.level}`, blocks: [], version: 1, status: "published", order: 1, sources: [], scope, ...extra });
const track = (key: string): Track => ({ id: key, key, name: key, order: 1, gating: { requiresAcceptedOffer: false }, scope: { level: "global", mode: "add" }, status: "published" }) as Track;

const T = [
  tpl("visa.passport", { level: "global", mode: "add" }, { order: 1 }),
  tpl("visa.apply", { level: "global", mode: "add" }, { order: 2 }),
  tpl("visa.apply", { level: "destination", country: "SE", mode: "override" }, { order: 2 }),
  tpl("visa.biometrics", { level: "destination", country: "SE", mode: "add" }, { order: 3 }),
  tpl("visa.apply", { level: "university", targetId: "u-lund", mode: "override" }, { order: 2 }),
  tpl("visa.passport", { level: "university", targetId: "u-lund", mode: "hide" }, { order: 1 }),
  tpl("visa.draft-only", { level: "destination", country: "SE", mode: "add" }, { order: 9, status: "draft" }),
];

describe("scope resolution as a student sees it", () => {
  it("global only", () => {
    const rows = mapForScope(T, "visa", { level: "global" });
    expect(rows.map((r) => `${r.key}:${r.origin}`)).toEqual(["visa.passport:added", "visa.apply:added"]);
  });
  it("country: inherits global, overrides apply, adds biometrics", () => {
    const rows = mapForScope(T, "visa", { level: "destination", country: "SE" }, {}, { studentOnly: true });
    expect(rows.map((r) => `${r.key}:${r.origin}:${r.from}`)).toEqual(["visa.passport:inherited:global", "visa.apply:overridden:destination", "visa.biometrics:added:destination"]);
  });
  it("another country only sees global", () => {
    const rows = mapForScope(T, "visa", { level: "destination", country: "NL" }, {}, { studentOnly: true });
    expect(rows.map((r) => r.key)).toEqual(["visa.passport", "visa.apply"]);
    expect(rows.every((r) => r.origin === "inherited")).toBe(true);
  });
  it("university: global + country + university override, hide removes a step for the student", () => {
    const sel = { level: "university" as const, targetId: "u-lund" };
    const admin = mapForScope(T, "visa", sel, { country: "SE" });
    expect(admin.find((r) => r.key === "visa.passport")?.origin).toBe("hidden");
    expect(admin.find((r) => r.key === "visa.apply")).toMatchObject({ origin: "overridden", from: "university" });
    expect(admin.find((r) => r.key === "visa.biometrics")?.origin).toBe("inherited");
    const student = mapForScope(T, "visa", sel, { country: "SE" }, { studentOnly: true });
    expect(student.map((r) => `${r.key}@${r.from}`)).toEqual(["visa.apply@university", "visa.biometrics@destination"]);
  });
  it("drafts show in the admin view as pending but never reach students", () => {
    const admin = mapForScope(T, "visa", { level: "destination", country: "SE" });
    expect(admin.find((r) => r.key === "visa.draft-only")).toMatchObject({ pending: true, origin: "added" });
    expect(mapForScope(T, "visa", { level: "destination", country: "SE" }, {}, { studentOnly: true }).some((r) => r.key === "visa.draft-only")).toBe(false);
  });
  it("matrix flags countries with no visa steps", () => {
    const cells = countryMatrix(T, [track("visa")], ["SE", "NL"]);
    expect(cells.find((c) => c.country === "SE")).toMatchObject({ status: "published", own: 2 });
    expect(cells.find((c) => c.country === "NL")).toMatchObject({ status: "missing", own: 0, visible: 2 });
    expect(missingCountryTracks(cells, [track("visa")])).toEqual([{ country: "NL", trackKey: "visa" }]);
  });
  it("visa and residence tracks are country scoped", () => {
    expect(isCountryScopedTrack("visa")).toBe(true);
    expect(isCountryScopedTrack("residence-permit")).toBe(true);
    expect(isCountryScopedTrack("admission")).toBe(false);
  });
});
