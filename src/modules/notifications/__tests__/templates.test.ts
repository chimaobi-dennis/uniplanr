import { describe, expect, it } from "vitest";
import { copyViolations, render, TEMPLATES, TemplateError } from "../templates";
import { SmsRouter, FakeSmsAdapter, smsSegments } from "../adapters";
import { InMemoryInbox } from "../stores";

const vars = { name: "Ada", title: "Submit portal form", dueLocal: "3 January 2026 at 13:00 (Africa/Lagos)", daysLeft: 3, daysOverdue: 2, place: "Lagos VAC", programme: "MSc Data Science", summary: "IELTS 6.5 now required", note: "Please upload your transcript", receiptId: "R-1", amount: "SEK 300", plan: "Pro" };

describe("templates", () => {
  for (const key of Object.keys(TEMPLATES)) {
    it(`renders "${key}" (snapshot) and passes the copy policy`, async () => {
      const r = render(key, vars);
      expect(r).toMatchSnapshot();
      expect(copyViolations(`${r.subject}\n${r.text}\n${r.sms}\n${r.inapp.title}\n${r.inapp.body}`)).toEqual([]);
      expect(r.text).toContain("pay any university fees directly to the university");
    });
  }
  it("fails loudly on a missing variable or unknown template", async () => {
    expect(() => render("deadline_approaching", { name: "A" })).toThrow(TemplateError);
    expect(() => render("nope", vars)).toThrow(TemplateError);
  });
  it("escapes HTML in variables", () => expect(render("advisor_note", { ...vars, note: "<script>x</script>" }).html).not.toContain("<script>"));
  it("copy policy catches forbidden claims", async () => {
    for (const bad of ["We will submit your application for you", "Uniplanr submits your applications", "We collect your university fees", "Pay university fees to us"]) expect(copyViolations(bad).length).toBeGreaterThan(0);
    for (const ok of ["You submit your own application on the portal", "Pay the university directly"]) expect(copyViolations(ok)).toEqual([]);
  });
  it("rejects a template override that breaks the policy", async () => {
    const evil = { welcome: { ...TEMPLATES.welcome!, body: "We will submit your application." } };
    expect(() => render("welcome", vars, evil)).toThrow(TemplateError);
  });
});

describe("sms routing and cost", () => {
  const router = new SmsRouter({ "fake-a": new FakeSmsAdapter("fake-a"), "fake-b": new FakeSmsAdapter("fake-b") });
  it("counts segments (GSM-7 160/153, UCS-2 70/67)", async () => {
    expect(smsSegments("a".repeat(160))).toBe(1);
    expect(smsSegments("a".repeat(161))).toBe(2);
    expect(smsSegments("é".repeat(1) + "漢".repeat(70))).toBe(2);
  });
  it("routes by country with per-segment cost", async () => {
    const r = router.resolve("+2348012345678", "x".repeat(200))!;
    expect(r.route.country).toBe("NG");
    expect(r.segments).toBe(2);
    expect(r.costMicroUsd).toBe(80_000);
    expect(router.resolve("+447700900123", "hi")!.route.country).toBe("GB");
    expect(router.resolve("+12025550123", "hi")!.adapter.name).toBe("fake-b");
  });
  it("disabled or unknown countries are unsupported", async () => {
    expect(router.supports("+923001234567")).toBe(false);
    expect(router.supports("+8613800000000")).toBe(false);
  });
  it("flags countries that need a sender ID / template registration", async () => {
    expect(router.countryOf("+2348012345678")).toMatchObject({ senderIdRequired: true, templateRegistrationRequired: true });
  });
});

describe("in-app inbox", () => {
  const t = (d: string) => new Date(d);
  const mk = (inbox: InMemoryInbox, n: number, type: "deadline" | "payment" = "deadline") => inbox.create({ userId: "u", type, priority: "normal", title: `t${n}`, body: "b" }, t("2026-01-01T00:00:00Z"));
  it("lists, counts, marks read, mark all, delete read", async () => {
    const i = new InMemoryInbox();
    const a = await mk(i, 1), b = await mk(i, 2, "payment");
    await mk(i, 3);
    expect(await i.unreadCount("u")).toBe(3);
    expect((await i.stats("u")).byType.payment).toEqual({ total: 1, unread: 1 });
    await i.markRead("u", a.id, t("2026-01-02T00:00:00Z"));
    expect(await i.list("u", { unreadOnly: true })).toHaveLength(2);
    expect(await i.list("u", { type: "payment" })).toHaveLength(1);
    await i.markUnread("u", a.id);
    expect(await i.markAllRead("u", t("2026-01-02T00:00:00Z"))).toBe(3);
    expect(await i.deleteRead("u")).toBe(3);
    expect(await i.list("u")).toHaveLength(0);
    expect(b.id).toBeTruthy();
  });
  it("users cannot touch each other's items", async () => {
    const i = new InMemoryInbox();
    const a = await mk(i, 1);
    expect(await i.markRead("other", a.id, new Date())).toBe(false);
    expect(await i.delete("other", a.id)).toBe(false);
  });
  it("30-day cleanup removes only old READ items", async () => {
    const i = new InMemoryInbox();
    const old = await mk(i, 1), oldUnread = await mk(i, 2), recent = await mk(i, 3);
    await i.markRead("u", old.id, t("2026-01-01T00:00:00Z"));
    await i.markRead("u", recent.id, t("2026-02-01T00:00:00Z"));
    expect(await i.cleanup(t("2026-02-05T00:00:00Z"))).toBe(1);
    expect((await i.list("u")).map((x) => x.id).sort()).toEqual([oldUnread.id, recent.id].sort());
  });
  it("dedupe key makes creation idempotent", async () => {
    const i = new InMemoryInbox();
    const x = { userId: "u", type: "system" as const, priority: "low" as const, title: "t", body: "b", dedupeKey: "k" };
    await i.create(x, new Date());
    await i.create(x, new Date());
    expect(await i.list("u")).toHaveLength(1);
  });
});
