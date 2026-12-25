import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectNoA11yViolations } from "@/components/test/a11y";
import { RouteError, RouteNotFound, errorDigest } from "./route-error";

describe("route error pages", () => {
  it("shows the digest as a reference, never the raw message, and retries", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    const error = Object.assign(new Error("connect ECONNREFUSED db.internal:5432"), { digest: "1234567890" });
    const { container } = render(<RouteError error={error} retry={retry} home={{ href: "/dashboard", label: "Back to dashboard" }} />);
    expect(screen.getByText("1234567890")).toBeTruthy();
    expect(container.textContent).not.toContain("ECONNREFUSED");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Back to dashboard" }).getAttribute("href")).toBe("/dashboard");
    await expectNoA11yViolations(container);
    log.mockRestore();
  });
  it("handles thrown values that are not errors", () => {
    expect(errorDigest("boom")).toBeUndefined();
    expect(errorDigest(null)).toBeUndefined();
    expect(errorDigest({ digest: 5 })).toBeUndefined();
  });
  it("not found offers a way home", async () => {
    const { container } = render(<RouteNotFound body="Gone." home={{ href: "/", label: "Go to the home page" }} />);
    expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
    await expectNoA11yViolations(container);
  });
});
