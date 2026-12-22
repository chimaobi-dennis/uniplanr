import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Form } from "./form";
import { SubmitButton } from "./submit-button";
import { failure, valuesOf, type FormState } from "./form-state";
import { usdToMicro } from "@/lib/money-input";

describe("a failed submit keeps what was typed", () => {
  it("shows the error next to the field and in a summary, keeps every typed value, clears the password", async () => {
    const seen: FormData[] = [];
    // The admin "register a model" flow: owner types 0.10 and 0.50 but leaves the reason too short.
    async function action(_p: FormState, fd: FormData): Promise<FormState> {
      seen.push(fd);
      const reason = String(fd.get("reason") ?? "");
      if (reason.length < 5) return failure(fd, { formError: "A reason of at least 5 characters is required", fieldErrors: { reason: "A reason of at least 5 characters is required" } });
      return { ok: true };
    }
    render(
      <Form action={action}>
        <label>Model id<input name="providerModelId" /></label>
        <label>Input price<input name="inUsd" /></label>
        <label>Output price<input name="outUsd" /></label>
        <label>Reason<input name="reason" /></label>
        <label>Password<input name="password" type="password" /></label>
        <label><input name="terms" type="checkbox" /> Terms</label>
        <SubmitButton>Register</SubmitButton>
      </Form>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Model id"), "openai/gpt-6-luna");
    await user.type(screen.getByLabelText("Input price"), "0.10");
    await user.type(screen.getByLabelText("Output price"), "0.50");
    await user.type(screen.getByLabelText("Reason"), "ok");
    await user.type(screen.getByLabelText("Password"), "hunter2-hunter2");
    await user.click(screen.getByLabelText(/Terms/));
    await user.click(screen.getByRole("button", { name: "Register" }));

    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));
    expect((screen.getByLabelText("Model id") as HTMLInputElement).value).toBe("openai/gpt-6-luna");
    expect((screen.getByLabelText("Input price") as HTMLInputElement).value).toBe("0.10");
    expect((screen.getByLabelText("Output price") as HTMLInputElement).value).toBe("0.50");
    expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("ok");
    expect((screen.getByLabelText(/Terms/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
    expect(screen.getAllByText("A reason of at least 5 characters is required").length).toBe(2); // summary + next to the field
    expect(screen.getByLabelText("Reason").getAttribute("aria-invalid")).toBe("true");
    expect(seen).toHaveLength(1);
  });

  it("the owner's prices convert to micro-USD", () => {
    expect([usdToMicro("0.10"), usdToMicro("0.50")]).toEqual([100_000, 500_000]);
  });

  it("never echoes secrets back", () => {
    const fd = new FormData();
    fd.set("email", "a@b.test"); fd.set("password", "x"); fd.set("apiKey", "sk-1"); fd.set("token", "t"); fd.set("cf-turnstile-response", "c");
    expect(valuesOf(fd)).toEqual({ email: "a@b.test" });
  });
});

/** Guard: a form that runs a server action must use the shared <Form> (values kept, errors inline), never a bare <form action={fn}>. */
describe("forms follow the pattern", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : []; });
  // Fine without it: a single-button inline "use server" form, plain URLs (GET), and client-controlled forms that already hold their values in state.
  const ALLOWED = [/action=\{\(fd\) =>/, /action=\{async \(\) => \{ "use server"/, /action="\/[^"]*"/, /action=\{logoutAction\}/, /action=\{endImpersonationAction\}/, /action=\{stopImpersonatingAction\}/];
  it("no bare <form action={serverAction}> under src/app", () => {
    const bad: string[] = [];
    for (const f of walk("src/app")) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/<form\b[^>]*\baction=\{/g)) { const head = s.slice(m.index, m.index + 160); if (!ALLOWED.some((a) => a.test(head))) bad.push(`${f}: ${head.slice(0, 80)}`); }
    }
    expect(bad).toEqual([]);
  });
});
