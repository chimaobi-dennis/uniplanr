import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations } from "@/components/test/a11y";
import { Button, ButtonLink } from "./button";
import { Checkbox, Input, Select, Switch, Textarea } from "./field";
import { Dialog, BottomSheet, Sheet } from "./dialog";
import { Tabs } from "./tabs";
import { ToastProvider, useToast } from "./toast";
import { Skeleton, SkeletonText } from "./skeleton";
import { EmptyState } from "./empty-state";
import { Badge } from "./badge";
import { Tooltip } from "./tooltip";
import { DataTable, toCsv, type Column } from "./data-table";

describe("buttons", () => {
  it("is accessible, busy while loading and disabled", async () => {
    const { container } = render(<><Button>Go</Button><Button loading>Saving</Button><ButtonLink href="/x">Link</ButtonLink></>);
    expect((screen.getByText("Saving").closest("button") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Saving").closest("button")?.getAttribute("aria-busy")).toBe("true");
    await expectNoA11yViolations(container);
  });
});

describe("fields", () => {
  it("labels inputs and links errors", async () => {
    const { container } = render(<><Input label="Email" error="Bad email" /><Textarea label="Bio" hint="Short" /><Select label="Degree" options={[{ value: "m", label: "Master" }]} placeholder="Pick" /><Checkbox label="Agree" /></>);
    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Bad email");
    await expectNoA11yViolations(container);
  });
  it("switch toggles via keyboard", async () => {
    const on = vi.fn();
    const { container } = render(<Switch label="Reminders" checked={false} onCheckedChange={on} />);
    const sw = screen.getByRole("switch", { name: "Reminders" });
    sw.focus();
    await userEvent.keyboard("{Enter}");
    expect(on).toHaveBeenCalledWith(true);
    await expectNoA11yViolations(container);
  });
});

describe("dialog", () => {
  it("opens, labels itself and closes", async () => {
    const onClose = vi.fn();
    const { container, rerender } = render(<Dialog open={false} onClose={onClose} title="Sure?">Body</Dialog>);
    rerender(<Dialog open onClose={onClose} title="Sure?" description="Detail">Body</Dialog>);
    const dlg = screen.getByRole("dialog", { name: "Sure?" });
    expect(dlg.hasAttribute("open")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
  it("sheet and bottom sheet render", async () => {
    const { container } = render(<><Sheet open onClose={() => {}} title="A">x</Sheet><BottomSheet open onClose={() => {}} title="B">y</BottomSheet></>);
    expect(screen.getAllByRole("dialog", { hidden: true }).length).toBe(2);
    await expectNoA11yViolations(container);
  });
});

describe("tabs", () => {
  it("supports arrow-key navigation and selected state", async () => {
    const { container } = render(<Tabs label="T" items={[{ id: "a", label: "A", content: "pa" }, { id: "b", label: "B", content: "pb" }]} />);
    const a = screen.getByRole("tab", { name: "A" });
    a.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "B" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("pb");
    await expectNoA11yViolations(container);
  });
});

function ToastDemo() {
  const { toast } = useToast();
  return <button onClick={() => toast({ title: "Saved", durationMs: 0 })}>fire</button>;
}
describe("toast", () => {
  it("announces in a polite live region and can be dismissed", async () => {
    const { container } = render(<ToastProvider><ToastDemo /></ToastProvider>);
    await userEvent.click(screen.getByText("fire"));
    expect(screen.getByRole("status").textContent).toContain("Saved");
    await expectNoA11yViolations(container);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.getByRole("status").textContent).not.toContain("Saved");
  });
});

describe("static display", () => {
  it("skeleton, empty state, badge are accessible", async () => {
    const { container } = render(<><SkeletonText /><Skeleton className="h-4" /><EmptyState title="Nothing" body="b" /><EmptyState title="Oops" tone="error" /><Badge>x</Badge></>);
    expect(screen.getByRole("alert").textContent).toContain("Oops");
    await expectNoA11yViolations(container);
  });
});

describe("tooltip", () => {
  it("shows on focus, hides on Escape, and describes the trigger", async () => {
    const { container } = render(<Tooltip label="Hint"><button>Trigger</button></Tooltip>);
    const btn = screen.getByRole("button", { name: "Trigger" });
    expect(screen.getByRole("tooltip", { hidden: true }).hasAttribute("hidden")).toBe(true);
    act(() => btn.focus());
    fireEvent.focus(btn);
    expect(screen.getByRole("tooltip").textContent).toBe("Hint");
    expect(btn.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("tooltip", { hidden: true }).hasAttribute("hidden")).toBe(true);
    await expectNoA11yViolations(container);
  });
});

type Row = { id: string; name: string; fee: number };
const cols: Column<Row>[] = [{ key: "name", header: "Name", sortable: true }, { key: "fee", header: "Fee", sortable: true }];
const rows: Row[] = [{ id: "1", name: "Beta", fee: 20 }, { id: "2", name: "Alpha", fee: 30 }, { id: "3", name: "=SUM(A1)", fee: 10 }];

describe("DataTable", () => {
  it("sorts, filters, selects and exports", async () => {
    const onExport = vi.fn();
    const { container } = render(<DataTable caption="T" columns={cols} rows={rows} rowId={(r) => r.id} selectable onExportCsv={onExport} pageSize={2} />);
    await userEvent.click(screen.getByRole("button", { name: "Name" }));
    const bodyRows = () => screen.getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(bodyRows()[0]).toContain("=SUM");
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBe("ascending");
    await userEvent.type(screen.getByRole("searchbox"), "alp");
    expect(bodyRows()).toHaveLength(1);
    await userEvent.click(screen.getByRole("checkbox", { name: "Select row 2" }));
    expect(screen.getByText("1 selected")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    expect(onExport.mock.calls[0][0]).toBe("Name,Fee\r\nAlpha,30");
    await expectNoA11yViolations(container);
  });
  it("paginates", async () => {
    render(<DataTable caption="P" columns={cols} rows={rows} rowId={(r) => r.id} pageSize={2} />);
    expect(screen.getByText(/page 1 of 2/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/page 2 of 2/)).toBeTruthy();
  });
  it("csv escapes quotes and blocks formula injection", () => {
    expect(toCsv(cols, [{ id: "x", name: 'a,"b"', fee: 1 }, { id: "y", name: "=1+1", fee: 2 }])).toBe(`Name,Fee\r\n"a,""b""",1\r\n'=1+1,2`);
  });
});
