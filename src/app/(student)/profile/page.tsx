import { apis } from "@/app/(student)/_lib/apis";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProfileForm } from "../_components/profile-form";
import { timeZoneOptions } from "../_components/time-zones";
import { loadStudent } from "../_lib/context";
import { getCatalog } from "@/modules/catalog";

export const metadata = { title: "Profile · Uniplanr" };

export default async function ProfilePage() {
  const { profile } = await loadStudent("/profile");
  if (!profile) return <EmptyState title="No profile yet" body="Chat with Uniplanr and your profile fills itself in." action={<ButtonLink href="/start">Start chatting</ButtonLink>} />;
  const { items } = await (await apis()).catalog.searchEditions({});
  const names = Object.fromEntries(items.map((v) => [v.edition.id, v.program.name]));
  const countries = (await getCatalog().listCountries()).map((c) => ({ value: c.code, label: c.name }));
  // Target intake is compared with an edition's portal period code when matching, so only the catalogue's admission periods are offered.
  const target = profile.preferences.targetIntake;
  const intakes = (await getCatalog().listAdmissionPeriods())
    .filter((p) => p.status !== "closed" || p.portalPeriodCode === target)
    .sort((a, b) => a.year - b.year || (a.term === "spring" ? 0 : 1) - (b.term === "spring" ? 0 : 1))
    .map((p) => ({ value: p.portalPeriodCode, label: p.label }))
    .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);
  // A saved value that is no longer an admission period stays selectable, so saving never drops it.
  if (target && !intakes.some((o) => o.value === target)) intakes.push({ value: target, label: target });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Your profile</h1>
      <p className="text-sm text-muted">Changing this can change which programmes fit you. We tell you what changed. Your saved plan steps are never removed.</p>
      <ProfileForm profile={profile} names={names} countries={countries} timeZones={timeZoneOptions(profile.personal.timeZone)} intakes={intakes} />
    </div>
  );
}
