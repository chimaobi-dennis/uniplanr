import { describe, expect, it } from "vitest";
import { buildPortalAccessInput, redactLegacyRow } from "./redact";

describe("redactLegacyRow", () => {
  it("redacts logins, keys, tokens and credits at any depth", () => {
    const out = redactLegacyRow({ id: 1, application_login: "a@b.c", application_password: "pw", nested: { api_key: "k", ok: 1 }, list: [{ remember_token: "t" }], credits: 100, name: "Ada" });
    expect(JSON.stringify(out)).not.toMatch(/a@b\.c|"pw"|"k"|"t"/);
    expect(out).toMatchObject({ id: 1, name: "Ada", nested: { ok: 1 }, credits: "[redacted]" });
  });
  it("keeps dates intact", () => {
    const d = new Date();
    expect(redactLegacyRow({ at: d }).at).toBe(d);
  });
});

describe("buildPortalAccessInput", () => {
  it("only returns input for in-flight cases with a stored login", () => {
    expect(buildPortalAccessInput({ inFlight: false, legacyApplicationId: "1", login: "a", password: "b" })).toBeNull();
    expect(buildPortalAccessInput({ inFlight: true, legacyApplicationId: "1", login: null, password: "b" })).toBeNull();
    expect(buildPortalAccessInput({ inFlight: true, legacyApplicationId: "1", login: "a", password: "b" })).toMatchObject({ notifyStudent: true });
  });
});
