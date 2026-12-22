import { redirect } from "next/navigation";
import type { ActionResult } from "@/modules/admin";

/** Runs a guarded action from a <form>, then redirects back with ?ok= or ?error= (no client JS needed). */
export async function runForm<R>(act: (raw: unknown) => Promise<ActionResult<R>>, fd: FormData, back: string, okTo?: (data: R) => string): Promise<never> {
  const r = await act(fd);
  const target = r.ok && okTo ? okTo(r.data) : back;
  const sep = target.includes("?") ? "&" : "?";
  redirect(r.ok ? `${target}${sep}ok=1` : `${target}${sep}error=${encodeURIComponent(r.error.message)}`);
}

export const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

import { randomUUID } from "node:crypto";
/** Fresh id for "new X" links (server-side). */
/** Real UUIDs so ids are valid for the Prisma catalogue as well as the in-memory one. */
export const newId = (_prefix?: string) => randomUUID();
