import { Form } from "@/components/ui/form";
import Link from "next/link";
import { registerAction } from "../actions";
import { AuthCard, BotWidget, ErrorNote, Field, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";
import { links } from "@/lib/links";

export const metadata = { title: "Create your account – Uniplanr" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const q = await searchParams;
  return (
    <AuthCard title="Create your account" intro="Anything you already told Uniplanr as a guest is kept.">
      <ErrorNote message={one(q.error)} />
      <Form action={registerAction} className="space-y-4">
        <input type="hidden" name="next" value={one(q.next) ?? "/"} />
        <Field label="Name" name="name" autoComplete="name" required={false} />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters." />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="terms" className="mt-1" required />
          {/* New tab, so what was typed in the form is not lost. */}
          <span>I accept the <a className="underline" href={links.terms} target="_blank" rel="noopener">terms of service</a> and the <a className="underline" href={links.privacy} target="_blank" rel="noopener">privacy policy</a> (each opens in a new tab).</span>
        </label>
        <BotWidget />
        <SubmitButton className={btnCls}>Create account</SubmitButton>
      </Form>
      <p className="text-sm">Already registered? <Link className="underline" href="/login">Log in</Link></p>
    </AuthCard>
  );
}
