import { Form } from "@/components/ui/form";
import { resetPasswordAction } from "../actions";
import { AuthCard, ErrorNote, Field, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Choose a new password – Uniplanr", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const q = await searchParams;
  return (
    <AuthCard title="Choose a new password" intro="You will be signed out everywhere else.">
      <ErrorNote message={one(q.error)} />
      <Form action={resetPasswordAction} className="space-y-4">
        <input type="hidden" name="token" value={one(q.token) ?? ""} />
        <Field label="New password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters." />
        <SubmitButton className={btnCls}>Save password</SubmitButton>
      </Form>
    </AuthCard>
  );
}
