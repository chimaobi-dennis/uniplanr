"use client";

import { useFormStatus } from "react-dom";
import type { ComponentProps } from "react";
import { InlineLoading } from "./skeleton";

/**
 * The only way to submit a form in this app. While the form's action runs it shows the inline bounce, is disabled (no double
 * submit) and announces `aria-busy`. Never a page spinner. Takes the button's own classes unchanged, so it can replace any raw
 * `<button>` in a form (`name`/`value`/`formAction` included). Needs a form `action` function to know the status; for a GET form
 * or a client `onSubmit`, own the pending state yourself and mark the button `data-pending-managed`.
 */
export function SubmitButton({ children, disabled, className, type = "submit", ...props }: Omit<ComponentProps<"button">, "type"> & { type?: "submit" | "reset" }) {
  const { pending } = useFormStatus();
  return (
    <button {...props} type={type} disabled={disabled || pending} aria-busy={pending || undefined} aria-disabled={disabled || pending || undefined}
      className={`${className ?? ""}${pending ? " cursor-progress" : ""}`.trim() || undefined}>
      {pending && <InlineLoading className="mr-2" />}
      {children}
    </button>
  );
}
