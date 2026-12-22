import { Form } from "@/components/ui/form";
import { twoFactorAction } from "../actions";
import { getAccounts } from "@/modules/accounts";
import { AuthCard, ErrorNote, Field, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";
import { QrCode } from "../_components/qr-code";
import { logger } from "@/lib/log/logger";

export const metadata = { title: "Two-factor sign-in – Uniplanr", robots: { index: false } };

/** What the person may be told, in plain words. Never a secret; the technical reason goes to the server log only. */
function explain(e: unknown): string {
  const name = e instanceof Error ? e.name : "Error";
  const message = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: unknown } | null)?.code;
  logger.error("auth.2fa_setup_failed", { name, code: typeof code === "string" ? code : undefined, message: message.slice(0, 300) });
  if (/CRYPTO_MASTER_KEY/.test(message)) return "Two-factor setup is unavailable: CRYPTO_MASTER_KEY is missing or invalid on the server.";
  if (code === "unauthenticated" || /sign in|unauthenticated/i.test(message)) return "Your session has ended. Sign in again, then come back to set up two-factor.";
  if (code === "conflict" && /already enabled/i.test(message)) return "Two-factor is already turned on for this account. Enter a code from your authenticator app instead.";
  const ref = typeof code === "string" ? ` (${name}, ${code})` : ` (${name})`;
  return `Two-factor setup could not start because of a server problem${ref}. The details are in the server log.`;
}

export default async function TwoFactorPage({ searchParams }: PageProps<"/2fa">) {
  const q = await searchParams;
  const setup = !!one(q.setup);
  let info: { secret: string; otpauthUrl: string } | null = null;
  let setupError: string | undefined;
  if (setup) {
    try { info = await getAccounts().beginTwoFactorSetup(); }
    catch (e) { setupError = explain(e); }
  }
  return (
    <AuthCard title={setup ? "Set up two-factor sign-in" : "Enter your 6-digit code"} intro={setup ? "Staff accounts need an authenticator app." : "Open your authenticator app."}>
      <ErrorNote message={one(q.error) ?? setupError} />
      {info ? (
        <div className="space-y-3 rounded-xl bg-ink/[.04] p-4 text-sm">
          <p>1. Scan this code with your authenticator app (Google Authenticator, 1Password, Authy).</p>
          <QrCode value={info.otpauthUrl} label="Authenticator QR code" />
          <p>2. Or type this key in by hand:</p>
          <p className="break-all text-center font-mono text-base font-semibold tracking-wider">{info.secret}</p>
          <p className="text-xs text-ink/60">3. Then enter the 6-digit code it shows below. Keep this key private; anyone with it can generate your codes.</p>
        </div>
      ) : null}
      {setup && !info ? null : (
        <Form action={twoFactorAction} className="space-y-4">
          <input type="hidden" name="next" value={one(q.next) ?? "/"} />
          {setup ? <input type="hidden" name="setup" value="1" /> : null}
          <Field label="Code" name="code" autoComplete="one-time-code" />
          <SubmitButton className={btnCls}>{setup ? "Turn on" : "Verify"}</SubmitButton>
        </Form>
      )}
    </AuthCard>
  );
}
