"use server";

import { redirect } from "next/navigation";
import { getAccounts } from "@/modules/accounts";
import { safeNext } from "./safe-next";
import { landingPath } from "./home-for";
import type { LoginResult } from "@/modules/accounts";
import { failure, type FormState } from "@/components/ui/form-state";
import { logger } from "@/lib/log/logger";

const str = (f: FormData, k: string) => (typeof f.get(k) === "string" ? (f.get(k) as string) : "");
const bot = (f: FormData) => str(f, "cf-turnstile-response") || undefined;
/** An expected error is returned with what was typed (never the password), so the form keeps its values and shows the message. */
const back = (f: FormData, msg: string, fieldErrors?: Record<string, string>): FormState => failure(f, { formError: msg, fieldErrors });
/** Duck-typed: in dev the AppError class can be loaded twice across Next layers, so `instanceof` is unreliable. */
const isAppError = (e: unknown): e is { name: "AppError"; code: string; message: string } =>
  typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AppError" && typeof (e as { code?: unknown }).code === "string";
/** What the person is told. An unexpected error is logged server-side with its reason (never a secret) and, where it is a known server
 *  misconfiguration, named in plain words instead of a generic message. */
const msgOf = (e: unknown) => {
  if (isAppError(e)) return e.message;
  const message = e instanceof Error ? e.message : String(e);
  logger.error("auth.action_failed", { name: e instanceof Error ? e.name : "Error", message: message.slice(0, 300) });
  if (/CRYPTO_MASTER_KEY/.test(message)) return "Two-factor is unavailable: CRYPTO_MASTER_KEY is missing or invalid on the server.";
  return "Something went wrong on our side. Please try again; if it keeps happening, the details are in the server log.";
};

function dest(r: LoginResult, next: string): string {
  if (r.status === "two_factor_required") return `/2fa?next=${encodeURIComponent(next)}`;
  if (r.status === "two_factor_setup_required") return `/2fa?setup=1&next=${encodeURIComponent(next)}`;
  return landingPath(next, r.session.roles);
}

export async function loginAction(_prev: FormState, f: FormData): Promise<FormState> {
  const next = safeNext(f.get("next"));
  let to: string;
  try {
    to = dest(await getAccounts().login({ email: str(f, "email"), password: str(f, "password"), botToken: bot(f) }), next);
  } catch (e) {
    return back(f, msgOf(e));
  }
  redirect(to);
}

export async function registerAction(_prev: FormState, f: FormData): Promise<FormState> {
  const next = safeNext(f.get("next"));
  if (f.get("terms") !== "on") return back(f, "Please accept the terms and privacy policy.", { terms: "Please accept the terms and privacy policy." });
  try {
    await getAccounts().register({
      email: str(f, "email"), password: str(f, "password"), name: str(f, "name") || undefined, botToken: bot(f),
      consents: { terms: "2026-12", privacy: "2026-12" },
    });
  } catch (e) {
    return back(f, msgOf(e));
  }
  redirect(`/verify?sent=1&next=${encodeURIComponent(next)}`);
}

/** Ends "view as": the person's session is revoked and the staff member's own session is restored. */
export async function endImpersonationAction() {
  await getAccounts().endImpersonation();
  redirect("/admin/users");
}

export async function logoutAction() {
  await getAccounts().logout();
  redirect("/");
}

export async function forgotPasswordAction(_prev: FormState, f: FormData): Promise<FormState> {
  try { await getAccounts().requestPasswordReset(str(f, "email"), bot(f)); } catch (e) {
    if (isAppError(e) && e.code !== "validation_failed" && e.code !== "rate_limited") throw e;
    if (isAppError(e)) return back(f, msgOf(e));
  }
  redirect("/forgot-password?sent=1"); // same response whether or not the address exists
}

export async function resetPasswordAction(_prev: FormState, f: FormData): Promise<FormState> {
  const token = str(f, "token");
  try { await getAccounts().resetPassword(token, str(f, "password")); } catch (e) {
    return back(f, msgOf(e));
  }
  redirect("/login?reset=1");
}

export async function verifyEmailAction(_prev: FormState, f: FormData): Promise<FormState> {
  let again = false;
  try { again = (await getAccounts().verifyEmail(str(f, "token"))).signInAgain; } catch (e) { return back(f, msgOf(e)); }
  redirect(again ? "/verify?done=signin" : "/verify?done=1");
}

export async function resendVerificationAction(_prev: FormState, f: FormData): Promise<FormState> {
  try { await getAccounts().resendVerification(str(f, "email")); } catch { /* same response */ }
  redirect("/verify?sent=1");
}

export async function twoFactorAction(_prev: FormState, f: FormData): Promise<FormState> {
  const next = safeNext(f.get("next"));
  const acc = getAccounts();
  let to: string;
  try {
    if (f.get("setup") === "1") await acc.confirmTwoFactorSetup(str(f, "code"));
    else await acc.verifyTwoFactor(str(f, "code"));
    to = landingPath(next, (await acc.whoAmI())?.roles ?? []);
  } catch (e) {
    return back(f, msgOf(e));
  }
  redirect(to);
}

export async function magicLinkRequestAction(_prev: FormState, f: FormData): Promise<FormState> {
  try { await getAccounts().requestMagicLink(str(f, "email"), bot(f)); } catch (e) {
    if (isAppError(e)) return back(f, msgOf(e));
    throw e;
  }
  redirect("/login?magic=1");
}

export async function magicLinkConsumeAction(_prev: FormState, f: FormData): Promise<FormState> {
  let to: string;
  try { to = dest(await getAccounts().consumeMagicLink(str(f, "token")), "/"); } catch (e) { return back(f, msgOf(e)); }
  redirect(to);
}

export async function acceptInviteAction(_prev: FormState, f: FormData): Promise<FormState> {
  const token = str(f, "token");
  let to: string;
  try {
    to = dest(await getAccounts().acceptInvite(token, { password: str(f, "password"), name: str(f, "name") || undefined }), "/");
  } catch (e) { return back(f, msgOf(e)); }
  redirect(to);
}
