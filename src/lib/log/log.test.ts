import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";
import { redactString, redactValue } from "./redact";
import { scrubSentryEvent } from "./sentry-scrub";

const lines = () => { const out: string[] = []; return { out, log: createLogger({ sink: (_l, s) => void out.push(s), now: () => new Date("2026-12-22T10:00:00Z"), min: "debug" }) }; };

describe("logger redaction", () => {
  const SECRETS = ["kemi.adeyemi@example.com", "hunter2-correct-horse", "sk_live_51NabcdefGHIJKLmnop", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456", "+2348012345678", "postgresql://user:pw@db.example.com:5432/postgres", "Bearer abcDEF1234567890xyz"];
  it("keeps emails, passwords, tokens and keys out of every field and message", () => {
    const { out, log } = lines();
    log.error("auth.failed", {
      email: SECRETS[0], password: SECRETS[1], apiKey: SECRETS[2], note: `user ${SECRETS[0]} sent ${SECRETS[3]} from ${SECRETS[4]}`,
      nested: { authorization: SECRETS[6], deep: { dsn: SECRETS[5], text: `connect ${SECRETS[5]}` } }, list: [SECRETS[2], "fine"], err: new Error(`bad key ${SECRETS[2]} for ${SECRETS[0]}`),
    });
    const line = out.join("\n");
    for (const s of SECRETS) expect(line).not.toContain(s);
    expect(JSON.parse(line)).toMatchObject({ level: "error", event: "auth.failed", ts: "2026-12-22T10:00:00.000Z", password: "[redacted]", email: "[redacted]" });
    expect(line).toContain("fine");
  });
  it("is one JSON object per line, honours the level, and fields cannot overwrite level or event", () => {
    const { out, log } = lines();
    createLogger({ sink: (_l, s) => void out.push(s), min: "warn" }).info("quiet", {});
    expect(out).toHaveLength(0);
    log.child({ module: "ai" }).warn("x", { level: "debug", event: "spoof" });
    expect(JSON.parse(out[0]!)).toMatchObject({ level: "warn", event: "x", module: "ai" });
  });
  it("survives circular objects, huge values and non-serialisable input", () => {
    const a: Record<string, unknown> = { n: BigInt(1), f: () => 1 }; a.self = a;
    expect(() => redactValue(a)).not.toThrow();
    expect(redactString("word ".repeat(1000))).toHaveLength(2000 + "…[truncated]".length);
    expect(redactString("x".repeat(5000))).toBe("[token]"); // long opaque strings are treated as credentials
  });
});

describe("Sentry scrubbing", () => {
  it("removes user, cookies, headers, bodies and query strings, and redacts messages", () => {
    const ev = scrubSentryEvent({
      user: { id: "u1", email: "a@b.co", ip_address: "1.2.3.4" },
      request: { url: "https://app.example.com/reset-password?token=abc123abc123abc123abc123abc123abc123abcd", cookies: { s: "x" }, headers: { cookie: "x" }, data: { password: "pw" }, query_string: "token=1" },
      message: "failed for kemi@example.com", exception: { values: [{ value: "bad sk_live_51NabcdefGHIJKLmnop" }] },
      extra: { password: "pw", ok: 1 }, breadcrumbs: [{ message: "to kemi@example.com", data: { token: "t" } }],
    });
    const s = JSON.stringify(ev);
    for (const bad of ["kemi@example.com", "a@b.co", "1.2.3.4", "pw", "abc123abc", "sk_live", "cookie"]) expect(s).not.toContain(bad);
    expect(ev.request!.url).toBe("https://app.example.com/reset-password");
    expect(ev.user).toBeUndefined();
  });
});
