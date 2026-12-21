import { DEFAULT_QUIET_HOURS } from "./config";
import { isQuiet, nextAllowed } from "./time";
import type { Category, Channel, ChannelEntitlements, PhoneNumber, QuietHours, UserContact } from "./types";

export type SmsBlock = "plan" | "no_phone" | "unverified" | "not_opted_in" | "opted_out" | "user_disabled" | "cap_reached" | "not_sms_worthy" | "country_unsupported";

export interface ChannelPlan {
  inapp: boolean;
  email: boolean;
  sms: boolean;
  /** why SMS was not used (when it was a candidate) */
  smsBlockedBy?: SmsBlock;
  /** send email if SMS ultimately fails even if email is otherwise off by preference */
  emailFallback: boolean;
  /** earliest time external channels may go out (quiet hours by student's time zone) */
  sendAt: Date;
  quietDeferred: boolean;
}

export interface PlanInput {
  entitlements: ChannelEntitlements;
  contact: UserContact;
  phone?: PhoneNumber;
  category: Category;
  smsWorthy: boolean;
  now: Date;
  smsCountrySupported?: boolean;
}

export function planChannels(i: PlanInput): ChannelPlan {
  const { entitlements: e, contact: c, phone: p, category, now } = i;
  const prefs = c.prefs;
  const marketingOff = category === "marketing" && prefs.marketingUnsubscribed;
  const inapp = e.inApp && prefs.inAppEnabled;
  const email = e.email && (category === "transactional" || (prefs.emailEnabled && !marketingOff));

  let sms = false;
  let smsBlockedBy: SmsBlock | undefined;
  if (category !== "marketing" && i.smsWorthy) {
    if (!e.sms) smsBlockedBy = "plan";
    else if (!prefs.smsEnabled) smsBlockedBy = "user_disabled";
    else if (!p) smsBlockedBy = "no_phone";
    else if (p.optedOutAt) smsBlockedBy = "opted_out";
    else if (!p.verifiedAt) smsBlockedBy = "unverified";
    else if (!p.smsOptIn) smsBlockedBy = "not_opted_in";
    else if (e.smsUsed >= e.smsMonthlyCap) smsBlockedBy = "cap_reached";
    else if (i.smsCountrySupported === false) smsBlockedBy = "country_unsupported";
    else sms = true;
  } else if (category !== "marketing") smsBlockedBy = "not_sms_worthy";

  const q: QuietHours = prefs.quietHours ?? DEFAULT_QUIET_HOURS;
  const sendAt = nextAllowed(now, c.timeZone, q);
  // SMS was attempted: if it fails we still reach the student by email (even if email is otherwise off).
  const emailFallback = e.email && sms;
  return { inapp, email, sms, smsBlockedBy, emailFallback, sendAt, quietDeferred: sendAt.getTime() !== now.getTime() };
}

export const channelsOf = (p: ChannelPlan): Channel[] => (["in_app", "email", "sms"] as const).filter((c) => p[c === "in_app" ? "inapp" : c]);
export { isQuiet };
