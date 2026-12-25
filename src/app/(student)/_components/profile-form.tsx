"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { ProfilePatch, StudentProfile } from "@/contracts";
import { Button } from "@/components/ui/button";
import { Input, Select, type SelectOption } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { updateProfileAction } from "../_actions";
import type { MatchImpact } from "../_lib/impact";

const LEVELS = ["secondary", "bachelor", "master", "phd", "other"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }));
const SCALES = ["gpa_4", "gpa_5", "gpa_10", "percentage", "uk_class", "german_1_5", "ects", "swedish", "custom"].map((v) => ({ value: v, label: v.replace("_", " ").toUpperCase() }));
const EXP = ["0-1", "2-3", "4-6", "6+"].map((v) => ({ value: v, label: `${v} years` }));

export function ProfileForm({ profile, names, countries, timeZones, intakes }: { profile: StudentProfile; names: Record<string, string>; countries: { value: string; label: string }[]; timeZones: SelectOption[]; intakes: SelectOption[] }) {
  // A saved value that is not in the list (an older free-typed code) stays selectable, so saving never drops it.
  const withCurrent = (code?: string | null) => (code && !countries.some((c) => c.value === code) ? [...countries, { value: code, label: code }] : countries);
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [impact, setImpact] = useState<MatchImpact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = profile.academic.highestDegree;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim();
    const gradeVal = s("gradeValue");
    const patch: ProfilePatch = {
      personal: { displayName: s("displayName") || undefined, nationality: s("nationality").toUpperCase() || undefined, residenceCountry: s("residenceCountry").toUpperCase() || undefined, timeZone: s("timeZone") || undefined },
      academic: {
        highestDegree: s("degreeLevel") ? { ...(d ?? { expected: false }), level: s("degreeLevel") as never, field: s("degreeField") || undefined } : d,
        grade: gradeVal && !Number.isNaN(Number(gradeVal)) ? { scale: s("gradeScale") as never, value: Number(gradeVal) } : profile.academic.grade,
        workExperience: (s("workExperience") || undefined) as never,
      },
      preferences: { desiredDegreeType: (s("desiredDegreeType") || "master") as never, interestKeywords: s("keywords").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10), targetIntake: s("targetIntake") || undefined },
    };
    start(async () => {
      const r = await updateProfileAction(patch);
      if (r.ok) { setError(null); setImpact(r.data ?? null); toast({ tone: "success", title: "Profile saved" }); } else { setError(r.error); }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6" aria-busy={pending}>
      {error && <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {impact?.changed && (
        <div role="status" className="rounded-2xl bg-lilac p-4 text-sm">
          <p className="font-semibold">Your matches changed</p>
          <ul className="mt-1 list-disc pl-5">
            {impact.added.map((id) => <li key={id}>New match: {names[id] ?? id}</li>)}
            {impact.improved.map((id) => <li key={id}>Better fit: {names[id] ?? id}</li>)}
            {impact.worsened.map((id) => <li key={id}>Lower fit: {names[id] ?? id}</li>)}
            {impact.removed.map((id) => <li key={id}>No longer listed: {names[id] ?? id}</li>)}
          </ul>
          <Link className="mt-2 inline-block font-semibold underline" href="/start?intent=review_matches">Review with Uniplanr</Link>
        </div>
      )}
      {impact && !impact.changed && <p role="status" className="rounded-2xl bg-success/10 p-3 text-sm">Saved. Your matches are unchanged.</p>}
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 font-display text-lg font-semibold">About you</legend>
        <Input name="displayName" label="Name" defaultValue={profile.personal.displayName ?? ""} />
        <Select name="timeZone" label="Time zone" hint="Deadline times are shown in this time zone" options={timeZones} placeholder="Choose" defaultValue={profile.personal.timeZone ?? ""} />
        <Select name="nationality" label="Nationality (country)" options={withCurrent(profile.personal.nationality)} placeholder="Choose" defaultValue={profile.personal.nationality ?? ""} />
        <Select name="residenceCountry" label="Country you live in" options={withCurrent(profile.personal.residenceCountry)} placeholder="Choose" defaultValue={profile.personal.residenceCountry ?? ""} />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 font-display text-lg font-semibold">Studies</legend>
        <Select name="degreeLevel" label="Highest degree" options={LEVELS} placeholder="Choose" defaultValue={d?.level ?? ""} />
        <Input name="degreeField" label="Field of study" defaultValue={d?.field ?? ""} />
        <Select name="gradeScale" label="Grade scale" options={SCALES} defaultValue={profile.academic.grade?.scale ?? "gpa_4"} />
        <Input name="gradeValue" label="Grade" type="number" step="0.01" defaultValue={profile.academic.grade?.value ?? ""} />
        <Select name="workExperience" label="Work experience" options={EXP} placeholder="Choose" defaultValue={profile.academic.workExperience ?? ""} />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 font-display text-lg font-semibold">What you want</legend>
        <Select name="desiredDegreeType" label="Degree you want" options={[{ value: "master", label: "Master" }, { value: "phd", label: "PhD" }]} defaultValue={profile.preferences.desiredDegreeType} />
        <Select name="targetIntake" label="Target intake" hint="The admission round you want to start in" options={intakes} placeholder="Not decided" defaultValue={profile.preferences.targetIntake ?? ""} />
        <div className="sm:col-span-2"><Input name="keywords" label="Interests (comma separated, up to 10)" defaultValue={profile.preferences.interestKeywords.join(", ")} /></div>
      </fieldset>
      <Button type="submit" variant="dark" loading={pending}>Save profile</Button>
    </form>
  );
}
