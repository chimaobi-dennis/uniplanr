import { Form } from "@/components/ui/form";
import Link from "next/link";
import { resendVerificationAction, verifyEmailAction } from "../actions";
import { AuthCard, ErrorNote, Field, InfoNote, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Verify your email – Uniplanr", robots: { index: false } };

/** The emailed link opens this page; verification is a POST (button) so mail scanners that prefetch links cannot consume the token. */
export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const q = await searchParams;
  const token = one(q.token);
  return (
    <AuthCard title="Verify your email">
      <ErrorNote message={one(q.error)} />
      {one(q.done) === "signin" ? (
        <InfoNote>Your email is verified. To keep your account safe, the password chosen at sign-up was removed because this link was opened in a different browser. <Link className="underline" href="/login">Sign in with an emailed link</Link> or <Link className="underline" href="/forgot-password">set a new password</Link>.</InfoNote>
      ) : one(q.done) ? <InfoNote>Your email is verified. <Link className="underline" href="/">Continue</Link></InfoNote> : null}
      {one(q.sent) ? <InfoNote>Check your inbox for the verification link.</InfoNote> : null}
      {token ? (
        <Form action={verifyEmailAction}>
          <input type="hidden" name="token" value={token} />
          <SubmitButton className={btnCls}>Confirm my email</SubmitButton>
        </Form>
      ) : (
        <Form action={resendVerificationAction} className="space-y-4">
          <Field label="Send the link again to" name="email" type="email" autoComplete="email" />
          <SubmitButton className={btnCls}>Resend</SubmitButton>
        </Form>
      )}
    </AuthCard>
  );
}
