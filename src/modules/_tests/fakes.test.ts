import { describe, expect, it } from "vitest";
import {
  EntitlementsSchema, ProgramEditionSchema, StepTemplateSchema, StudentProfileSchema, KnowledgeEntrySchema,
} from "@/contracts";
import { fixtureEditions } from "../catalog";
import { fixtureProfile } from "../accounts";
import { fixtureTemplates } from "../guides";
import { fixtureKnowledge } from "../knowledge";
import { fixtureEntitlements, createBillingFake } from "../billing";
import { createMatchingFake } from "../matching";
import { createGuidesFake } from "../guides";
import { createAiFake } from "../ai";
import { createNotificationsFake } from "../notifications";
import { getBilling } from "../billing";
import { moduleMode } from "../_shared/select";

describe("fixtures validate against contracts", () => {
  it("editions", () => fixtureEditions.forEach((e) => expect(() => ProgramEditionSchema.parse(e)).not.toThrow()));
  it("profile", () => expect(() => StudentProfileSchema.parse(fixtureProfile)).not.toThrow());
  it("templates", () => fixtureTemplates.forEach((t) => expect(() => StepTemplateSchema.parse(t)).not.toThrow()));
  it("knowledge", () => fixtureKnowledge.forEach((k) => expect(() => KnowledgeEntrySchema.parse(k)).not.toThrow()));
  it("entitlements per plan", () => (["free", "pro", "premium"] as const).forEach((p) => expect(() => EntitlementsSchema.parse(fixtureEntitlements("u", p))).not.toThrow()));
});

describe("fake behaviour", () => {
  it("matching gives a verdict and hides scholarship detail on free", async () => {
    const m = createMatchingFake();
    const res = await m.matchPrograms(fixtureProfile);
    expect(res.length).toBeGreaterThan(0);
    expect((await m.matchScholarships(fixtureProfile, fixtureEntitlements("u", "free"))).full).toBeNull();
    expect((await m.matchScholarships(fixtureProfile, fixtureEntitlements("u", "pro"))).full).not.toBeNull();
  });
  it("guide creation yields dated steps", async () => {
    const g = await createGuidesFake().createGuide(fixtureProfile, ["ed_ds_ht2027"]);
    expect(g.steps.length).toBeGreaterThan(0);
    expect(g.steps[0].due?.timeZone).toBe("Europe/Stockholm");
  });
  it("document slot is idempotent and limited", async () => {
    const b = createBillingFake("free");
    const input = { userId: "u", target: { type: "program_edition" as const, id: "e1" }, docType: "sop" };
    expect((await b.consumeDocumentSlot(input)).alreadyConsumed).toBe(false);
    expect((await b.consumeDocumentSlot(input)).alreadyConsumed).toBe(true);
    expect((await b.consumeDocumentSlot({ ...input, target: { type: "program_edition", id: "e2" } })).reason).toBe("limit_reached");
  });
  it("ai fake records calls", async () => {
    const ai = createAiFake();
    await ai.run("classify", { x: 1 }, { userId: null, plan: "free" });
    expect(ai.calls).toHaveLength(1);
  });
  it("notifications are idempotent", async () => {
    const n = createNotificationsFake();
    const ev = { userId: "u", key: "k", vars: {}, idempotencyKey: "a" };
    expect(await n.notify(ev)).toHaveLength(1);
    expect(await n.notify(ev)).toHaveLength(0);
  });
});

describe("module selection", () => {
  it("defaults to fake outside production and honours MODULE_<NAME>", () => {
    expect(moduleMode("billing")).toBe("fake");
    process.env.MODULE_BILLING = "real";
    expect(getBilling()).toBeDefined(); // WS-L real adapter exists (integration)
    delete process.env.MODULE_BILLING;
    process.env.MODULE_ALL = "real";
    expect(moduleMode("billing")).toBe("real");
    delete process.env.MODULE_ALL;
    expect(getBilling()).toBeDefined();
  });
});

describe("singletons", () => {
  it("getX() returns the same instance until reset", async () => {
    const { resetSingletons, globalSingleton } = await import("../_shared/singleton");
    resetSingletons();
    expect(getBilling()).toBe(getBilling());
    expect(globalSingleton("x", () => ({}))).toBe(globalSingleton("x", () => ({})));
  });
});
