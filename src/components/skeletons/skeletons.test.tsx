import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoA11yViolations } from "../test/a11y";
import * as S from "./index";

const pages = [
  ["ProgramListSkeleton", S.ProgramListSkeleton],
  ["ProgramDetailSkeleton", S.ProgramDetailSkeleton],
  ["StudentDashboardSkeleton", S.StudentDashboardSkeleton],
  ["PlanBoardSkeleton", S.PlanBoardSkeleton],
  ["ChatSkeleton", S.ChatSkeleton],
  ["DocumentsSkeleton", S.DocumentsSkeleton],
  ["AdminTableSkeleton", S.AdminTableSkeleton],
  ["AdminFormSkeleton", S.AdminFormSkeleton],
  ["StepBuilderSkeleton", S.StepBuilderSkeleton],
  ["AuthFormSkeleton", S.AuthFormSkeleton],
] as const;

describe.each(pages)("%s", (_name, Component) => {
  it("is one busy status region with no a11y violations and no spinner", async () => {
    const { container } = render(<Component />);
    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
    expect(container.innerHTML).not.toMatch(/animate-spin/);
    await expectNoA11yViolations(container);
  });
});
