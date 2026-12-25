import { apis } from "@/app/(student)/_lib/apis";
import { SettingsForm } from "../_components/settings-form";
import { timeZoneOptions } from "../_components/time-zones";
import { UsageMeters } from "../_components/bits";
import { loadStudent } from "../_lib/context";
import { defaultMatrix, maskPhone, REMINDER_TYPES, smsState, type ChannelMatrix } from "../_lib/settings";
import { getMatrix } from "../_lib/store";
import { usageMeters } from "../_lib/usage";

export const metadata = { title: "Settings · Uniplanr" };

export default async function SettingsPage() {
  const { userId, entitlements, timeZone } = await loadStudent("/settings");
  const prefs = await (await apis()).notifications.getPreferences(userId);
  const sms = smsState(entitlements, prefs);
  const saved = await getMatrix(userId);
  const matrix = defaultMatrix();
  if (saved) for (const r of REMINDER_TYPES) matrix[r.key] = { ...matrix[r.key], ...saved[r.key] };
  else for (const r of REMINDER_TYPES) matrix[r.key] = { email: prefs.email, in_app: prefs.inApp, sms: sms.available && prefs.sms.optedIn };
  const tz = prefs.timeZone ?? timeZone;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <h1 className="font-display text-2xl font-semibold">Settings</h1>
      <SettingsForm matrix={matrix as ChannelMatrix} quietStart={prefs.quietHours.start} quietEnd={prefs.quietHours.end} timeZone={tz} timeZones={timeZoneOptions(tz)}
        sms={sms} phoneMasked={prefs.sms.verifiedPhone ? maskPhone(prefs.sms.verifiedPhone) : undefined} smsOptedIn={prefs.sms.optedIn} />
      <section aria-labelledby="use-h" className="space-y-3"><h2 id="use-h" className="font-display text-lg font-semibold">Usage</h2><UsageMeters meters={usageMeters(entitlements)} /></section>
    </div>
  );
}
