import { Form } from "@/components/ui/form";
import Link from "next/link";
import { loginAction, magicLinkRequestAction } from "../actions";
import { AuthCard, BotWidget, ErrorNote, Field, InfoNote, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Log in – Uniplanr" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const q = await searchParams;
  return (
    <AuthCard title="Log in" intro="Pick up where you left off. Your chat and saved programmes come with you.">
      <ErrorNote message={one(q.error)} />
      {one(q.reset) ? <InfoNote>Password updated. Log in with the new one.</InfoNote> : null}
      {one(q.magic) ? <InfoNote>If that address has an account, a sign-in link is on its way.</InfoNote> : null}
      <Form action={loginAction} className="space-y-4">
        <input type="hidden" name="next" value={one(q.next) ?? "/"} />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
        <BotWidget />
        <SubmitButton className={btnCls}>Log in</SubmitButton>
      </Form>
      <Form action={magicLinkRequestAction} className="space-y-3 border-t border-ink/10 pt-4">
        <Field label="Or get a sign-in link by email" name="email" type="email" autoComplete="email" />
        <SubmitButton className={`${btnCls} bg-white ring-1 ring-ink/20`}>Email me a link</SubmitButton>
      </Form>
      <p className="text-sm"><Link className="underline" href="/forgot-password">Forgot your password?</Link> · <Link className="underline" href="/register">Create an account</Link></p>
    </AuthCard>
  );
}
