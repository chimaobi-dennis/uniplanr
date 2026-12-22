import { twoFactorAction } from "../actions";
import { getAccounts } from "@/modules/accounts";
import { AuthCard, ErrorNote, Field, btnCls, one } from "../ui";

export const metadata = { title: "Two-factor sign-in – Uniplanr", robots: { index: false } };

export default async function TwoFactorPage({ searchParams }: PageProps<"/2fa">) {
  const q = await searchParams;
  const setup = !!one(q.setup);
  const info = setup ? await getAccounts().beginTwoFactorSetup().catch(() => null) : null;
  return (
    <AuthCard title={setup ? "Set up two-factor sign-in" : "Enter your 6-digit code"} intro={setup ? "Staff accounts need an authenticator app." : "Open your authenticator app."}>
      <ErrorNote message={one(q.error)} />
      {info ? (
        <p className="break-all rounded-xl bg-ink/[.04] p-4 text-sm">
          Add this key to your authenticator app: <strong>{info.secret}</strong>
          <span className="mt-2 block text-xs text-ink/60">{info.otpauthUrl}</span>
        </p>
      ) : null}
      <form action={twoFactorAction} className="space-y-4">
        <input type="hidden" name="next" value={one(q.next) ?? "/"} />
        {setup ? <input type="hidden" name="setup" value="1" /> : null}
        <Field label="Code" name="code" autoComplete="one-time-code" />
        <button className={btnCls} type="submit">{setup ? "Turn on" : "Verify"}</button>
      </form>
    </AuthCard>
  );
}
