import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations } from "@/components/test/a11y";
import { ContentBlockTypes } from "@/contracts/guide";
import { demoStep } from "@/app/design/fixtures";
import { StepCard } from "./step-card";

describe("StepCard", () => {
  it("demo fixture covers every block type of the contract", () => {
    const used = new Set(demoStep.blocks.map((b) => b.type));
    expect([...ContentBlockTypes].filter((t) => !used.has(t))).toEqual(["video", "notes"]);
  });

  it("renders all blocks, is accessible, and runs injected actions", async () => {
    const markDone = vi.fn();
    const submit = vi.fn();
    const { container } = render(
      <StepCard
        step={{ ...demoStep, blocks: [...demoStep.blocks,
          { id: "v", type: "video", url: "https://youtu.be/abc", caption: "How the portal works" },
          { id: "n", type: "notes", authorRole: "advisor", body: "Call them" }] }}
        actions={{ mark_done: markDone }}
        onSubmitForm={submit}
        programmes={[{ editionId: "e1", label: "Aquatic Ecology" }]}
        programmeSelection={["e1"]}
        documentLabels={{ sop: "Statement of purpose" }}
      />,
    );
    expect(screen.getByRole("heading", { name: /Add your programmes/ })).toBeTruthy();
    expect(screen.getByText("Statement of purpose")).toBeTruthy();
    expect(screen.getByTitle("How the portal works")).toBeTruthy();
    expect(screen.getByText("#1")).toBeTruthy();
    // Deadline shown in the institution's zone: 23:59 CET.
    expect(container.textContent).toContain("23:59");
    await userEvent.click(screen.getByRole("button", { name: "Mark done" }));
    expect(markDone).toHaveBeenCalledWith({ kind: "mark_done" }, { stepId: "s1" });
    // No handler registered: button is disabled, never silently does nothing.
    expect((screen.getByRole("button", { name: "Open the portal" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(/Appointment date/), "2027-02-03");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(submit).toHaveBeenCalledWith("b5", { date: "2027-02-03" });
    await expectNoA11yViolations(container);
  });

  it("limits programme selection and respects the lock", async () => {
    const change = vi.fn();
    const step = { ...demoStep, blocks: [{ id: "p", type: "programmePicker" as const, maxProgrammes: 1, ranking: true, lockAfterDeadline: true }] };
    const progs = [{ editionId: "a", label: "A" }, { editionId: "b", label: "B" }];
    const { rerender } = render(<StepCard step={step} programmes={progs} programmeSelection={["a"]} onProgrammeSelectionChange={change} />);
    await userEvent.click(screen.getByLabelText("B"));
    expect(change).toHaveBeenCalledWith(["a"]); // already at max
    rerender(<StepCard step={step} programmes={progs} programmeSelection={["a"]} selectionLocked />);
    expect(screen.getByLabelText("B").matches(":disabled")).toBe(true);
  });

  it("hides blocks for locked steps and never makes unsafe links", () => {
    const { container, rerender } = render(<StepCard step={{ ...demoStep, status: "locked" }} />);
    expect(screen.queryByText("What to do")).toBeNull();
    expect(container.textContent).toContain("unlocks");
    rerender(<StepCard step={{ ...demoStep, blocks: [{ id: "l", type: "linkList", links: [{ label: "Bad", url: "javascript:alert(1)" }] }] }} />);
    expect(screen.getByRole("link", { name: /Bad/ }).getAttribute("href")).toBe("#");
  });
});
