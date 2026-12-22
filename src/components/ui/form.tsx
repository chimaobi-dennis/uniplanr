"use client";

import { useActionState, useEffect, useLayoutEffect, useRef, type ComponentProps } from "react";
import { initialFormState, type FormState } from "./form-state";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const esc = (s: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, "\\$&"));

/** Puts back what the person typed (React resets uncontrolled fields after an action) and shows each error next to its field. */
function paint(form: HTMLFormElement, state: FormState) {
  form.querySelectorAll("[data-field-error]").forEach((n) => n.remove());
  form.querySelectorAll("[aria-invalid]").forEach((n) => { n.removeAttribute("aria-invalid"); n.removeAttribute("aria-describedby"); });
  if (state.ok) return;
  for (const [name, raw] of Object.entries(state.values ?? {})) {
    const want = Array.isArray(raw) ? raw : [raw];
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${esc(name)}"]`).forEach((el) => {
      const type = (el as HTMLInputElement).type;
      if (type === "password" || type === "file" || type === "hidden" || type === "submit") return;
      if (type === "checkbox" || type === "radio") (el as HTMLInputElement).checked = want.includes(el.value);
      else if (el instanceof HTMLSelectElement && el.multiple) Array.from(el.options).forEach((o) => { o.selected = want.includes(o.value); });
      else el.value = want[0] ?? "";
    });
  }
  let n = 0;
  for (const [name, message] of Object.entries(state.fieldErrors ?? {})) {
    const el = form.querySelector<HTMLElement>(`[name="${esc(name)}"]`);
    if (!el) continue;
    const id = `fe-${name.replace(/[^a-z0-9]/gi, "_")}-${n++}`;
    const p = document.createElement("p");
    p.id = id; p.setAttribute("data-field-error", ""); p.setAttribute("role", "alert");
    p.className = "mt-1 text-xs font-medium text-red-700";
    p.textContent = message;
    (el.closest("label") ?? el).insertAdjacentElement("afterend", p); // after the label, so the field's accessible name stays unchanged
    el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", id);
  }
}

/**
 * The only form wrapper: runs a server action that returns a FormState, keeps what was typed when it fails, shows the errors (summary on
 * top, message next to each field) and takes focus to the summary. Submit buttons must be SubmitButton (pending state, no double submit).
 * Passwords are never put back.
 */
export function Form({ action, children, ...props }: Omit<ComponentProps<"form">, "action"> & { action: Action }) {
  const [state, run] = useActionState(action, initialFormState);
  const ref = useRef<HTMLFormElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (ref.current) paint(ref.current, state); }, [state]);
  useEffect(() => { if (!state.ok) summary.current?.focus(); }, [state]);
  const messages = Object.values(state.fieldErrors ?? {});
  return (
    <form {...props} ref={ref} action={run}>
      {!state.ok && (state.formError || messages.length > 0) ? (
        <div ref={summary} tabIndex={-1} role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.formError ? <p className="font-medium">{state.formError}</p> : <p className="font-medium">Please fix the highlighted fields.</p>}
          {messages.length > 0 && state.formError && !messages.includes(state.formError) ? <ul className="mt-1 list-disc pl-5">{messages.map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
        </div>
      ) : null}
      {children}
    </form>
  );
}
