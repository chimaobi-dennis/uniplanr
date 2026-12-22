import { expect, test } from "@playwright/test";
import { knownIssue } from "./helpers/known";

test.describe("anonymous chat (fake chat module)", () => {
  test("start page offers prompts, the three-step side panel and the scope notice", async ({ page }) => {
    await page.goto("/start");
    await expect(page.getByRole("heading", { name: "Chat with Uniplanr" })).toBeVisible();
    await expect(page.getByRole("button", { name: /bachelor's degree and want a master's/i })).toBeVisible();
    await expect(page.getByText(/you apply on the official portal/i).first()).toBeVisible();
    await expect(page.getByText("1. Your profile")).toBeAttached();
    await expect(page.getByText("2. Matches")).toBeAttached();
    await expect(page.getByText("3. Your plan")).toBeAttached();
  });

  test("a visitor sends a message and gets a streamed reply without signing in", async ({ page }) => {
    await page.goto("/start");
    await page.getByLabel("Message Uniplanr").fill("I have a bachelor's degree in biology");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("I have a bachelor's degree in biology")).toBeVisible();
    await expect(page.getByText(/Uniplanr never submits your application for you/)).toBeVisible();
    await expect(page.getByText(/Connection lost/)).toHaveCount(0);
  });

  test("a suggested prompt starts a conversation", async ({ page }) => {
    await page.goto("/start");
    await page.getByRole("button", { name: /What are the deadlines for autumn 2027/ }).click();
    await expect(page.getByText(/Uniplanr never submits/)).toBeVisible();
  });

  test("programme deep link pre-fills the question and validates its parameters", async ({ page }) => {
    await page.goto("/start?programme=data-science-msc&edition=ed_ds_ht2027");
    await expect(page.getByLabel("Message Uniplanr")).toHaveValue(/data-science-msc/);
    // hostile values are not trusted as instructions
    await page.goto("/start?programme=%3Cscript%3Ealert(1)%3C%2Fscript%3E");
    await expect(page.getByLabel("Message Uniplanr")).not.toHaveValue(/script/i);
  });

  test("the conversation appears in the visitor's history and resumes", async ({ page }) => {
    await page.goto("/start");
    await page.getByLabel("Message Uniplanr").fill("Hello, history please");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/Uniplanr never submits/)).toBeVisible();
    await page.goto("/chat");
    await expect(page.getByRole("heading", { name: /your conversations|chat history/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /conversation|hello/i }).first()).toBeVisible();
  });

  test("a first-time visitor can open the history page directly", async ({ page }) => {
    knownIssue("WS-B / WS-G", "/chat calls requireActor() in a server component, which tries to set the guest cookie during render: 'Cookies can only be modified in a Server Action or Route Handler'");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const res = await page.goto("/chat");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Your conversations" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("API: over-long message and empty message are rejected, not streamed", async ({ request }) => {
    const long = await request.post("/api/chat", { data: { text: "x".repeat(5000) } });
    expect(long.status(), "1000-char cap").toBeGreaterThanOrEqual(400);
    const empty = await request.post("/api/chat", { data: { text: "" } });
    expect(empty.status()).toBeGreaterThanOrEqual(400);
  });

  test("API: another visitor cannot read a conversation by id", async ({ playwright, baseURL }) => {
    knownIssue("WS-G", "createChatFake().getTranscript ignores the actor, so any visitor can read any conversation id (re-check with MODULE_CHAT=real)");
    const a = await playwright.request.newContext({ baseURL });
    const res = await a.post("/api/chat", { data: { text: "private note" } });
    const first = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "conversation");
    expect(first?.conversationId).toBeTruthy();
    const b = await playwright.request.newContext({ baseURL });
    const read = await b.get(`/api/chat/${first.conversationId}`);
    expect(read.status(), "stranger reading someone else's conversation").toBeGreaterThanOrEqual(400);
    const own = await a.get(`/api/chat/${first.conversationId}`);
    expect(own.status()).toBe(200);
    await a.dispose(); await b.dispose();
  });
});

// T1-T3 end to end. The chat fake never extracts a profile, so matches and a plan cannot appear.
test.describe("chat to profile to matches to plan", () => {
  test("student states their profile in chat and sees matches and a dated plan", async () => {
    knownIssue("WS-G / WS-B", "needs MODULE_CHAT=real with scripted AI, or POST /api/e2e/seed-profile (asked of WS-B); fake chat only returns one canned line");
    // 1. chat: "Bachelor's in biology, GPA 3.6, IELTS 7, want a master's in Sweden"
    // 2. side panel: profile card shows degree + English; matches list contains Data Science (MSc) with verdict
    // 3. pick the programme -> /plan/<id> shows dated steps with the edition's deadlines in Europe/Stockholm
  });
  test("plan survives a reload (anonymous session cookie)", async () => {
    knownIssue("WS-G / WS-B", "depends on the previous journey");
  });
});
