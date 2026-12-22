"use server";

import { redirect } from "next/navigation";
import { getAccounts } from "@/modules/accounts";
import { safeNext } from "./safe-next";
import { landingPath } from "./home-for";
import type { LoginResult } from "@/modules/accounts";

const str = (f: FormData, k: string) => (typeof f.get(k) === "string" ? (f.get(k) as string) : "");
const bot = (f: FormData) => str(f, "cf-turnstile-response") || undefined;
const back = (path: string, msg: string, extra = ""): never => redirect(`${path}?error=${encodeURIComponent(msg)}${extra}`);
/** Duck-typed: in dev the AppError class can be loaded twice across Next layers, so `instanceof` is unreliable. */
const isAppError = (e: unknown): e is { name: "AppError"; code: string; message: string } =>
  typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AppError" && typeof (e as { code?: unknown }).code === "string";
/** What the person is told. An unexpected error is logged server-side with its reason (never a secret) and, where it is a known server
 *  misconfiguration, named in plain words instead of a generic message. */
const msgOf = (e: unknown) => {
  if (isAppError(e)) return e.message;
  const message = e instanceof Error ? e.message : String(e);
  console.error(`[auth] action failed: ${e instanceof Error ? e.name : "Error"}: ${message.slice(0, 300)}`);
  if (/CRYPTO_MASTER_KEY/.test(message)) return "Two-factor is unavailable: CRYPTO_MASTER_KEY is missing or invalid on the server.";
  return "Something went wrong on our side. Please try again; if it keeps happening, the details are in the server log.";
};

function dest(r: LoginResult, next: string): string {
  if (r.status === "two_factor_required") return `/2fa?next=${encodeURIComponent(next)}`;
  if (r.status === "two_factor_setup_required") return `/2fa?setup=1&next=${encodeURIComponent(next)}`;
  return landingPath(next, r.session.roles);
}

export async function loginAction(f: FormData) {
  const next = safeNext(f.get("next"));
  let to: string;
  try {
    to = dest(await getAccounts().login({ email: str(f, "email"), password: str(f, "password"), botToken: bot(f) }), next);
  } catch (e) {
    return back("/login", msgOf(e), `&next=${encodeURIComponent(next)}`);
  }
  redirect(to);
}

export async function registerAction(f: FormData) {
  const next = safeNext(f.get("next"));
  if (f.get("terms") !== "on") return back("/register", "Please accept the terms and privacy policy.");
  try {
    await getAccounts().register({
      email: str(f, "email"), password: str(f, "password"), name: str(f, "name") || undefined, botToken: bot(f),
      consents: { terms: "2026-12", privacy: "2026-12" },
    });
  } catch (e) {
    return back("/register", msgOf(e));
  }
  redirect(`/verify?sent=1&next=${encodeURIComponent(next)}`);
}

export async function logoutAction() {
  await getAccounts().logout();
  redirect("/");
}

export async function forgotPasswordAction(f: FormData) {
  try { await getAccounts().requestPasswordReset(str(f, "email"), bot(f)); } catch (e) {
    if (isAppError(e) && e.code !== "validation_failed" && e.code !== "rate_limited") throw e;
    if (isAppError(e)) return back("/forgot-password", msgOf(e));
  }
  redirect("/forgot-password?sent=1"); // same response whether or not the address exists
}

export async function resetPasswordAction(f: FormData) {
  const token = str(f, "token");
  try { await getAccounts().resetPassword(token, str(f, "password")); } catch (e) {
    return back("/reset-password", msgOf(e), `&token=${encodeURIComponent(token)}`);
  }
  redirect("/login?reset=1");
}

export async function verifyEmailAction(f: FormData) {
  try { await getAccounts().verifyEmail(str(f, "token")); } catch (e) { return back("/verify", msgOf(e)); }
  redirect("/verify?done=1");
}

export async function resendVerificationAction(f: FormData) {
  try { await getAccounts().resendVerification(str(f, "email")); } catch { /* same response */ }
  redirect("/verify?sent=1");
}

export async function twoFactorAction(f: FormData) {
  const next = safeNext(f.get("next"));
  const acc = getAccounts();
  let to: string;
  try {
    if (f.get("setup") === "1") await acc.confirmTwoFactorSetup(str(f, "code"));
    else await acc.verifyTwoFactor(str(f, "code"));
    to = landingPath(next, (await acc.whoAmI())?.roles ?? []);
  } catch (e) {
    return back("/2fa", msgOf(e), `${f.get("setup") === "1" ? "&setup=1" : ""}&next=${encodeURIComponent(next)}`);
  }
  redirect(to);
}

export async function magicLinkRequestAction(f: FormData) {
  try { await getAccounts().requestMagicLink(str(f, "email"), bot(f)); } catch (e) {
    if (isAppError(e)) return back("/login", msgOf(e));
    throw e;
  }
  redirect("/login?magic=1");
}

export async function magicLinkConsumeAction(f: FormData) {
  let to: string;
  try { to = dest(await getAccounts().consumeMagicLink(str(f, "token")), "/"); } catch (e) { return back("/login", msgOf(e)); }
  redirect(to);
}

export async function acceptInviteAction(f: FormData) {
  const token = str(f, "token");
  let to: string;
  try {
    to = dest(await getAccounts().acceptInvite(token, { password: str(f, "password"), name: str(f, "name") || undefined }), "/");
  } catch (e) { return back("/invite", msgOf(e), `&token=${encodeURIComponent(token)}`); }
  redirect(to);
}
