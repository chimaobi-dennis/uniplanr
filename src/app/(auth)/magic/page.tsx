import { magicLinkConsumeAction } from "../actions";
import { AuthCard, btnCls, one } from "../ui";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "Sign in – Uniplanr", robots: { index: false } };

export default async function MagicPage({ searchParams }: PageProps<"/magic">) {
  const q = await searchParams;
  return (
    <AuthCard title="Finish signing in">
      <form action={magicLinkConsumeAction}>
        <input type="hidden" name="token" value={one(q.token) ?? ""} />
        <SubmitButton className={btnCls}>Sign me in</SubmitButton>
      </form>
    </AuthCard>
  );
}
