import { afterEach, describe, expect, it } from "vitest";
import { e2eOutbox } from "./e2e";

describe("e2eOutbox gate", () => {
  const prev = { ...process.env };
  afterEach(() => { process.env = { ...prev }; });
  it("is closed unless E2E_AUTH is on and not production", () => {
    delete process.env.E2E_AUTH;
    expect(e2eOutbox()).toBeNull();
    process.env.E2E_AUTH = "1";
    expect(e2eOutbox()).not.toBeNull();
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect(e2eOutbox()).toBeNull();
  });
});
