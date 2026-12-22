import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations } from "@/components/test/a11y";
import { MessageBubble } from "./message-bubble";
import { StreamingText } from "./streaming-text";
import { ToolCard } from "./tool-card";
import { SidePanel } from "./side-panel";
import { SuggestedReplies } from "./suggested-replies";
import { UsageMeter } from "./usage-meter";
import { Composer } from "./composer";
import { ChatShell } from "@/components/shells/chat-shell";
import { StudentShell } from "@/components/shells/student-shell";
import { AdminShell } from "@/components/shells/admin-shell";

describe("chat components", () => {
  it("bubbles label the speaker and list sources", async () => {
    const { container } = render(<><MessageBubble role="assistant" sources={[{ label: "Guide", href: "https://example.com" }]}>Hello</MessageBubble><MessageBubble role="user">Hi</MessageBubble></>);
    expect(screen.getByText("Uniplanr said:")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Guide/ }).getAttribute("rel")).toContain("noopener");
    await expectNoA11yViolations(container);
  });
  it("streaming text flags busy and tool card announces progress", async () => {
    const { container } = render(<><StreamingText text="Typing" streaming /><ToolCard title="Searching" status="running" /></>);
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    expect(screen.getByText("in progress")).toBeTruthy();
    await expectNoA11yViolations(container);
  });
  it("suggested replies select and composer sends on Enter, not Shift+Enter", async () => {
    const pick = vi.fn(), send = vi.fn();
    const { container } = render(<><SuggestedReplies options={["Yes", "No"]} onSelect={pick} /><Composer onSend={send} /></>);
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(pick).toHaveBeenCalledWith("Yes");
    await userEvent.type(screen.getByLabelText("Message"), "hello{Shift>}{Enter}{/Shift}more");
    expect(send).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(send).toHaveBeenCalledWith("hello\nmore");
    await expectNoA11yViolations(container);
  });
  it("usage meter shows percentages, fair use and warns when high", async () => {
    const { container } = render(<><UsageMeter label="AI" used={95} limit={100} /><UsageMeter label="Docs" used={2} limit={null} unit="documents" /><SidePanel title="Plan">x</SidePanel></>);
    const meter = screen.getByRole("meter", { name: "AI" });
    expect(meter.getAttribute("aria-valuenow")).toBe("95");
    expect(screen.getByText("95% used")).toBeTruthy();
    expect(container.textContent).toContain("fair use");
    await expectNoA11yViolations(container);
  });
});

describe("shells", () => {
  it("ChatShell exposes the conversation as a live log and opens the panel as a sheet", async () => {
    const { container } = render(<ChatShell messages={<MessageBubble role="user">Hi</MessageBubble>} composer={<Composer onSend={() => {}} />} panel={<SidePanel title="Plan">panel body</SidePanel>} />);
    expect(screen.getByRole("log", { name: "Conversation" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Your plan/ }));
    expect(screen.getByRole("dialog", { name: "Your plan" }).hasAttribute("open")).toBe(true);
    await expectNoA11yViolations(container);
  });
  it("Student and Admin shells mark the active link", async () => {
    const { container } = render(<>
      <StudentShell activeHref="/app/plan" nav={[{ label: "Plan", href: "/app/plan" }, { label: "Chat", href: "/app/chat" }]}>c</StudentShell>
      <AdminShell title="Programmes" activeHref="/admin/programs" groups={[{ heading: "Catalogue", items: [{ label: "Programmes", href: "/admin/programs" }] }]}>c</AdminShell>
    </>);
    expect(screen.getAllByRole("link", { current: "page" }).length).toBeGreaterThanOrEqual(3);
    await expectNoA11yViolations(container);
  });
});
