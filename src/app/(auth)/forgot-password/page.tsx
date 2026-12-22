import { Form } from "@/components/ui/form";
import { forgotPasswordAction } from "../actions";
import { AuthCard, BotWidget, ErrorNote, Field, InfoNote, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Reset your password – Uniplanr" };

export default async function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  const q = await searchParams;
  return (
    <AuthCard title="Reset your password" intro="We will email you a link that works for one hour.">
      <ErrorNote message={one(q.error)} />
      {one(q.sent) ? <InfoNote>If that address has an account, a reset link is on its way.</InfoNote> : null}
      <Form action={forgotPasswordAction} className="space-y-4">
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <BotWidget />
        <SubmitButton className={btnCls}>Send reset link</SubmitButton>
      </Form>
    </AuthCard>
  );
}
