import { connection } from "next/server";
import type { Actor } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { getContainer } from "@/server/container";

/** Composition runs once per process (configures chat and the other real modules) before any chat call. */
export async function ensureWired(): Promise<void> { await getContainer(); }

/** Route handlers and server actions: the signed-in user, or the guest (a guest session is started on demand). */
export async function requireChatActor(): Promise<Actor> { await ensureWired(); return getAccounts().requireActor(); }

/** Server Component renders (cookies cannot be written): null when there is no session. Never creates one. */
export async function peekChatActor(): Promise<Actor | null> { await connection(); await ensureWired(); return getAccounts().peekActor(); }

/** `instanceof AppError` can fail across module copies in dev; compare by name. */
export const isAppError = (e: unknown): e is { name: "AppError"; code: string; message: string; toBody(): { code: string; message: string; retryable: boolean } } =>
  typeof e === "object" && e !== null && (e as { name?: string }).name === "AppError";
