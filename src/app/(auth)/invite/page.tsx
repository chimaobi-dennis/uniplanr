import { Form } from "@/components/ui/form";
import { acceptInviteAction } from "../actions";
import { AuthCard, ErrorNote, Field, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Accept your invitation – Uniplanr", robots: { index: false } };

export default async function InvitePage({ searchParams }: PageProps<"/invite">) {
  const q = await searchParams;
  return (
    <AuthCard title="Accept your invitation" intro="Choose your own password. Nobody at Uniplanr will ever email you one.">
      <ErrorNote message={one(q.error)} />
      <Form action={acceptInviteAction} className="space-y-4">
        <input type="hidden" name="token" value={one(q.token) ?? ""} />
        <Field label="Name" name="name" autoComplete="name" required={false} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters." />
        <SubmitButton className={btnCls}>Create my account</SubmitButton>
      </Form>
    </AuthCard>
  );
}
