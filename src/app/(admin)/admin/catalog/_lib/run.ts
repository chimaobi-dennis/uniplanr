import { redirect } from "next/navigation";
import type { ActionResult } from "@/modules/admin";
import { failure, type FormState } from "@/components/ui/form-state";

/**
 * Runs a guarded action from a <Form>. Success redirects with ?ok=1 (the next page starts clean). An error is returned, not thrown or
 * redirected, with what was typed, so the form keeps its values and shows the error next to the field (see components/ui/form).
 */
export async function runForm<R>(act: (raw: unknown) => Promise<ActionResult<R>>, fd: FormData, back: string, okTo?: (data: R) => string): Promise<FormState> {
  const r = await act(fd);
  if (!r.ok) {
    const details = r.error.details as { fieldErrors?: Record<string, string> } | undefined;
    return failure(fd, { formError: r.error.message, fieldErrors: details?.fieldErrors ?? (r.error.field ? { [r.error.field]: r.error.message } : undefined) });
  }
  const target = okTo ? okTo(r.data) : back;
  redirect(`${target}${target.includes("?") ? "&" : "?"}ok=1`);
}

export const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

import { randomUUID } from "node:crypto";
/** Fresh id for "new X" links (server-side). */
/** Real UUIDs so ids are valid for the Prisma catalogue as well as the in-memory one. */
export const newId = (_prefix?: string) => randomUUID();
