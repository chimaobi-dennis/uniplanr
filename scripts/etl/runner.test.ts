import { describe, expect, it } from "vitest";
import { MemorySink, MemorySource } from "./io";
import { runEtl } from "./runner";
import { groupLegacyPrograms } from "./steps/programs";

const source = () =>
  new MemorySource({
    users: [
      { id: 1, email: "A@Example.test", name: "A", password: "$2y$hash", role: "student", isAdmin: 0, adminAccess: 0, status: "active", subscription_tier: "premium", subscription_expires_at: "2099-01-01T00:00:00Z", credits: 4242, remember_token: "tok" },
      { id: 2, email: "not-an-email", password: "x" },
      { id: 3, email: "c@example.test", role: "student", isAdmin: 1, adminAccess: 0 },
    ],
    programs: [
      { id: 10, course_name: "Data Science, Master's", course_code: "DEMO-1", university_name: "Demo University", level: "Master", status: 0, city: "Demoville", duration: "2 years" },
      { id: 11, course_name: "Data Science Masters", course_code: "DEMO-9", university_name: "Demo  University", level: "master", status: 1, city: "Demoville", duration: "2 years" },
      { id: 12, course_name: "Data Science, Master's", course_code: "X", university_name: "Demo University", level: "Master", status: 3, city: "Elsewhere", duration: "1 year" },
      { id: 13, course_name: "", course_code: "Y", university_name: "Demo University", level: "Master", status: 0 },
    ],
    applications: [
      { id: 100, user_id: 1, status: 1, progress: "4", track: "premium", payment_id: "pi_1", application_login: "stud@example.test", application_password: "secret-pw" },
      { id: 101, user_id: 1, status: 1, progress: "6", track: "premium", payment_id: "pi_2", application_login: "done@example.test", application_password: "secret-pw2" },
      { id: 102, user_id: 3, status: 1, progress: "2", track: "self-service", payment_id: "self-service", application_login: "free@example.test", application_password: "secret-pw3" },
    ],
    payment_orders: [
      { id: 1, user_id: 1, status: "completed", plan_id: "pro" },
      { id: 2, user_id: 1, status: "incomplete" },
      { id: 3, status: "complete" },
    ],
  });

const encrypt = async (p: string) => ({ ciphertext: new TextEncoder().encode("enc:" + p.length), keyId: "k1" });

describe("runEtl", () => {
  it("accounts for 100% of rows and is idempotent", async () => {
    const sink = new MemorySink();
    const first = await runEtl({ mode: "dry-run", source: source(), sink, encrypt });
    expect(first.accounted).toBe(true);
    expect(first.totals.read).toBe(3 + 4 + 3 + 3);
    expect(first.totals.quarantined).toBe(1 + 1 + 1); // bad email, nameless programme, payment without user
    const second = await runEtl({ mode: "dry-run", source: source(), sink, encrypt });
    expect(second.totals.migrated).toBe(0);
    expect(second.totals.unchanged).toBeGreaterThan(0);
    expect(second.steps.map((s) => s.checksum)).toEqual(first.steps.map((s) => s.checksum));
  });

  it("never carries credentials, keys or credits into data, quarantine or the report", async () => {
    const sink = new MemorySink();
    const report = await runEtl({ mode: "dry-run", source: source(), sink, encrypt });
    const everything = JSON.stringify([...sink.rows.entries()].filter(([k]) => !k.startsWith("portal_access:")).map(([, v]) => v.data)) + JSON.stringify(sink.quarantined) + JSON.stringify(report);
    for (const secret of ["secret-pw", "stud@example.test", "done@example.test", "free@example.test", "4242", "tok", "$2y$hash"]) {
      if (secret === "$2y$hash") continue; // bcrypt hash is intentionally kept in the user row, checked below
      expect(everything).not.toContain(secret);
    }
    expect(JSON.stringify(sink.all("user"))).toContain("$2y$hash");
  });

  it("imports a portal login only for the in-flight case, encrypted", async () => {
    const sink = new MemorySink();
    await runEtl({ mode: "dry-run", source: source(), sink, encrypt });
    expect([...sink.rows.keys()].filter((k) => k.startsWith("portal_access:"))).toEqual(["portal_access:100"]);
    const stored = JSON.stringify(sink.all("portal_access"));
    expect(stored).not.toContain("secret-pw");
  });

  it("skips portal import without an encrypt function instead of storing plaintext", async () => {
    const sink = new MemorySink();
    const r = await runEtl({ mode: "dry-run", source: source(), sink });
    expect(sink.all("portal_access")).toHaveLength(0);
    expect(r.steps.find((s) => s.entity === "guide")?.flags["portal_access_skipped_no_encrypt"]).toBe(1);
  });

  it("flags role conflicts and keeps least privilege", async () => {
    const sink = new MemorySink();
    const r = await runEtl({ mode: "dry-run", source: source(), sink });
    expect(r.steps.find((s) => s.entity === "user")?.flags["role_conflict"]).toBe(1);
    expect(sink.rows.get("user:3")?.data).toMatchObject({ role: "student" });
  });
});

describe("groupLegacyPrograms", () => {
  it("collapses yearly duplicates and flags disagreeing groups", () => {
    const groups = groupLegacyPrograms([
      { id: 1, course_name: "Data Science, Master's", university_name: "Demo University", level: "Master", duration: "2 years", city: "A" },
      { id: 2, course_name: "Data Science Master's", university_name: "Demo  University", level: "master", duration: "2 years", city: "A" },
      { id: 3, course_name: "Data Science Master's", university_name: "Demo University", level: "master", duration: "1 year", city: "A" },
      { id: 4, course_name: "Other", university_name: "Demo University", level: "master" },
    ]);
    expect(groups).toHaveLength(2);
    const ds = groups.find((g) => g.rows.length === 3)!;
    expect(ds.uncertain).toBe(true);
    expect(ds.reasons).toEqual(["duration_differs"]);
    expect(groups.find((g) => g.rows.length === 1)!.uncertain).toBe(false);
  });
});
