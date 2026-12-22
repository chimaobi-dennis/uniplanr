/**
 * The one shape every form action returns when something is wrong. Expected errors (validation, "not allowed", "that email exists") are
 * returned, never thrown, together with what the person typed, so a failed submit never wipes the form.
 */
export interface FormState {
  ok: boolean;
  /** Summary shown at the top of the form. */
  formError?: string;
  /** Message per field name, shown next to the field. */
  fieldErrors?: Record<string, string>;
  /** What was typed, by field name (a name used more than once gives a list). Never contains passwords, keys or tokens. */
  values?: Record<string, string | string[]>;
}

export const initialFormState: FormState = { ok: true };

/** Names that are never sent back to the browser: secrets must be typed again. */
export const NEVER_ECHO = /pass(word)?|secret|token|api_?key|(^|[._-])key$|credential|^cf-turnstile|^\$ACTION|^code$/i;

export function valuesOf(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [name, v] of fd.entries()) {
    if (typeof v !== "string" || NEVER_ECHO.test(name)) continue;
    const prev = out[name];
    out[name] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
  }
  return out;
}

export function failure(fd: FormData | null, e: { formError?: string; fieldErrors?: Record<string, string> }): FormState {
  return { ok: false, ...(e.formError ? { formError: e.formError } : {}), ...(e.fieldErrors && Object.keys(e.fieldErrors).length ? { fieldErrors: e.fieldErrors } : {}), ...(fd ? { values: valuesOf(fd) } : {}) };
}
