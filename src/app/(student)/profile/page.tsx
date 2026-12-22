import { apis } from "@/app/(student)/_lib/apis";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProfileForm } from "../_components/profile-form";
import { loadStudent } from "../_lib/context";
import { getCatalog } from "@/modules/catalog";

export const metadata = { title: "Profile · Uniplanr" };

export default async function ProfilePage() {
  const { profile } = await loadStudent("/profile");
  if (!profile) return <EmptyState title="No profile yet" body="Chat with Uniplanr and your profile fills itself in." action={<ButtonLink href="/start">Start chatting</ButtonLink>} />;
  const { items } = await (await apis()).catalog.searchEditions({});
  const names = Object.fromEntries(items.map((v) => [v.edition.id, v.program.name]));
  const countries = (await getCatalog().listCountries()).map((c) => ({ value: c.code, label: c.name }));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Your profile</h1>
      <p className="text-sm text-muted">Changing this can change which programmes fit you. We tell you what changed. Your saved plan steps are never removed.</p>
      <ProfileForm profile={profile} names={names} countries={countries} />
    </div>
  );
}
