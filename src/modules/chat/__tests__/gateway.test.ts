import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the gateway's own test kit (in-memory registry + fake provider) is the supported way to test against it
import { createTestGateway } from "../../ai/testing";
import { configureChat } from "../configure";
import { stubAccounts, stubBilling, stubCatalog, stubDocuments, stubGuides, stubKnowledge, stubMatching, stubNotifications } from "../testkit";
import { anon, call, collect, textOf } from "./helpers";
import type { ChatEvent } from "../api";

/** End to end through the REAL ai gateway (registry, routes, handlers, streaming) with a scripted provider. */
describe("student journey through the real ai gateway", () => {
  it("/start -> profile -> matches -> plan", async () => {
    const { gateway, fake } = await createTestGateway();
    const mainReplies = [
      call("matchPrograms", {}),
      "Here's what you need to do next: pick the programmes you like and I'll build your plan.",
      call("createGuide", { editionIds: ["ed_ds_ht2027"] }),
      "Your Application Guide is ready. This step involves creating your portal account; you'll apply directly to the university.",
    ];
    fake.script("fake-primary", (req) => {
      const sys = req.system ?? "";
      if (sys.includes('"abusive"')) return { text: '{"abusive":false}' };
      if (sys.startsWith("Extract student profile facts")) {
        return { text: JSON.stringify({ certain: { academic: { highestDegree: { level: "bachelor", field: "computer_science", expected: false }, grade: { scale: "gpa_4", value: 3.4 }, languageTests: [{ test: "ielts_academic", overall: 7, planned: false }] }, personal: { nationality: "NG" } }, uncertain: [] }) };
      }
      return { text: mainReplies.shift() ?? "Okay." };
    });
    const accounts = stubAccounts();
    const chat = configureChat({ db: null, apis: { accounts, billing: stubBilling(), catalog: stubCatalog(), matching: stubMatching(), guides: stubGuides(), knowledge: stubKnowledge(), documents: stubDocuments(), notifications: stubNotifications(), ai: gateway } });

    const e1 = await collect(chat.handleMessage(anon, { text: "I have a bachelor in computer science, 3.4 GPA on a 4.0 scale, IELTS 7.0, from Nigeria" }));
    const id = (e1.at(-1) as Extract<ChatEvent, { type: "done" }>).conversationId;
    expect(accounts.saved.length).toBeGreaterThan(0); // profile written
    const matches = e1.find((e) => e.type === "tool_result" && e.tool === "matchPrograms");
    expect(matches && matches.type === "tool_result" && matches.result.ok).toBe(true);
    expect(textOf(e1)).toMatch(/pick the programmes/);

    const e2 = await collect(chat.handleMessage(anon, { conversationId: id, text: "Please build my plan for Data Science" }));
    const plan = e2.find((e) => e.type === "tool_result" && e.tool === "createGuide");
    expect(plan && plan.type === "tool_result" && plan.result.ui).toBe("step_card");
    expect(textOf(e2)).toMatch(/Application Guide/);
    expect(e2.some((e) => e.type === "error")).toBe(false);
    expect((await chat.getTranscript(anon, id)).length).toBe(4);
  });
});
