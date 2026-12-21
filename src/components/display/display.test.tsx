import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations } from "@/components/test/a11y";
import { ProgressRing } from "./progress-ring";
import { EditionBadge } from "./edition-badge";
import { DeadlineTimeline } from "./deadline-timeline";
import { UpgradePrompt } from "./upgrade-prompt";
import { AnalyticsGate, ConsentBanner, CONSENT_KEY } from "./consent-banner";
import { formatDeadline } from "./format";
import { ProgramCard } from "@/components/programs/program-card";
import { samplePrograms } from "@/lib/sample-programs";

describe("format", () => {
  it("renders a deadline in the institution's time zone, not the viewer's", () => {
    expect(formatDeadline("2027-01-15T22:59:00Z", "Europe/Stockholm", false)).toBe("15 Jan 2027");
    expect(formatDeadline("2027-01-15T23:30:00Z", "Europe/Stockholm", false)).toBe("16 Jan 2027"); // already next day in Stockholm
  });
});

describe("display components", () => {
  it("ProgressRing exposes its value", async () => {
    const { container } = render(<ProgressRing value={62.4} label="Plan" />);
    expect(screen.getByRole("img", { name: "Plan: 62%" })).toBeTruthy();
    await expectNoA11yViolations(container);
  });
  it("EditionBadge + UpgradePrompt + ProgramCard", async () => {
    const { container } = render(<><EditionBadge intake="Autumn 2027" status="unverified" /><UpgradePrompt title="Unlock" body="More" ctaHref="/upgrade" planName="Pro" /><ul><ProgramCard p={samplePrograms[0]} layout="grid" edition={{ intake: "Autumn 2027", status: "open" }} /></ul></>);
    expect(screen.getByText("Unverified")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See plans" }).getAttribute("href")).toBe("/upgrade");
    await expectNoA11yViolations(container);
  });
  it("DeadlineTimeline sorts, flags overdue and marks done", async () => {
    const now = new Date("2027-01-05T12:00:00Z");
    const { container } = render(<DeadlineTimeline now={now} items={[
      { id: "b", title: "Later", at: "2027-01-15T12:00:00Z", timeZone: "Europe/Stockholm" },
      { id: "a", title: "Missed", at: "2027-01-01T12:00:00Z", timeZone: "Europe/Stockholm" },
      { id: "c", title: "Finished", at: "2026-12-01T12:00:00Z", timeZone: "UTC", done: true },
    ]} />);
    expect(screen.getAllByRole("listitem").map((l) => l.querySelector("p")?.textContent)).toEqual(["Finished", "Missed", "Later"]);
    expect(container.textContent).toContain("4 days overdue");
    expect(container.textContent).toContain("in 10 days");
    await expectNoA11yViolations(container);
  });
});

describe("consent", () => {
  it("loads analytics only after the visitor accepts", async () => {
    localStorage.removeItem(CONSENT_KEY);
    const { container } = render(<><ConsentBanner /><AnalyticsGate><span>tracker</span></AnalyticsGate></>);
    expect(screen.queryByText("tracker")).toBeNull();
    await expectNoA11yViolations(container);
    await act(async () => { await userEvent.click(screen.getByRole("button", { name: "Accept analytics" })); });
    expect(screen.getByText("tracker")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Cookie consent" })).toBeNull();
  });
  it("decline keeps analytics off and hides the banner", async () => {
    localStorage.removeItem(CONSENT_KEY);
    render(<><ConsentBanner /><AnalyticsGate><span>tracker</span></AnalyticsGate></>);
    await act(async () => { await userEvent.click(screen.getByRole("button", { name: "Decline" })); });
    expect(screen.queryByText("tracker")).toBeNull();
    expect(localStorage.getItem(CONSENT_KEY)).toBe("denied");
  });
});
