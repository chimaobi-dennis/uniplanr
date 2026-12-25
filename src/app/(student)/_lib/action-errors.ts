import { unstable_rethrow } from "next/navigation";
import { logger } from "@/lib/log/logger";
import { DecisionError } from "./decisions";

export const GENERIC_ACTION_ERROR = "Something went wrong on our side. Please try again.";

/** Duck-typed: the AppError class can be loaded twice across Next layers, so `instanceof` is unreliable. */
const isAppError = (e: unknown): e is { code: string; message: string } =>
  typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AppError" && typeof (e as { code?: unknown }).code === "string";

/**
 * Turns a thrown value into what a student action returns.
 * - Next's own control-flow throws (redirect to /login, notFound) are rethrown, never turned into a message.
 * - AppError and DecisionError carry text written for the student, so that text is returned.
 * - Anything else (database, provider, bug) is logged with the action name and answered with a generic sentence: its message may
 *   name tables, hosts or queries and must not reach the browser.
 */
export function failAction(e: unknown, action = "student.action"): { ok: false; error: string } {
  unstable_rethrow(e);
  if (isAppError(e)) {
    if (e.code === "internal") logger.error("student.action_failed", { action, name: "AppError", errorCode: e.code, message: e.message.slice(0, 300) });
    return { ok: false, error: e.code === "internal" ? GENERIC_ACTION_ERROR : e.message };
  }
  if (e instanceof DecisionError) return { ok: false, error: e.message };
  const message = e instanceof Error ? e.message : String(e);
  logger.error("student.action_failed", { action, name: e instanceof Error ? e.name : "Error", message: message.slice(0, 300) });
  return { ok: false, error: GENERIC_ACTION_ERROR };
}
