import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/contracts";

const logged: { event: string; fields: Record<string, unknown> }[] = [];
vi.mock("@/lib/log/logger", () => ({ logger: { error: (event: string, fields: Record<string, unknown>) => logged.push({ event, fields }) } }));

import { failAction, GENERIC_ACTION_ERROR } from "./action-errors";
import { DecisionError } from "./decisions";

describe("failAction", () => {
  it("returns the message of an error written for the student", () => {
    expect(failAction(new AppError("not_found", "Plan not found."))).toEqual({ ok: false, error: "Plan not found." });
    expect(failAction(new DecisionError("You already accepted an offer."))).toEqual({ ok: false, error: "You already accepted an offer." });
  });

  it("hides an unexpected error's message and logs it with the action name", () => {
    logged.length = 0;
    const r = failAction(new Error('relation "uniplanr.guide" does not exist at db.internal:5432'), "completeStep");
    expect(r).toEqual({ ok: false, error: GENERIC_ACTION_ERROR });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ event: "student.action_failed", fields: { action: "completeStep", name: "Error" } });
    expect(String(logged[0]!.fields.message)).toContain("does not exist");
  });

  it("hides an internal AppError too", () => {
    expect(failAction(new AppError("internal", "pool exhausted")).error).toBe(GENERIC_ACTION_ERROR);
  });

  it("lets a redirect thrown inside the action pass through", () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login?next=%2Fdashboard;307;" });
    expect(() => failAction(redirect)).toThrow("NEXT_REDIRECT");
  });
});
