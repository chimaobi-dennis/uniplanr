/** Consent screen text (ADMIN_PLAN §3.3a). Versioned: bump CONSENT_VERSION whenever the wording changes. */
export const PORTAL_SHARING_CONSENT_VERSION = "portal-sharing-2026-12";

export const PORTAL_SHARING_CONSENT = {
  title: "Share your portal login with your advisor (optional)",
  alternativesFirst: "Before you do: your advisor can also guide you over a screen-share, or give you a checklist so you add everything yourself. Those need no login at all.",
  points: [
    "The admissions portal's own terms may not allow sharing login details. You stay responsible for your portal account.",
    "Use a password you do not use anywhere else, and change it after your advisor is done.",
    "Uniplanr never needs your portal login for any part of the product. Our own features never use it.",
    "Only you and your currently assigned Premium advisor can see it. Support and admin staff cannot reveal it. Every reveal is logged and you are notified.",
    "Your advisor must not submit or finalise anything in the portal without your explicit confirmation.",
    "You can revoke at any time: the stored value is deleted immediately. It is also deleted when it expires, when your advisor changes, 30 days after your final admission decision, and if you delete your account.",
  ],
  checkboxLabel: "I understand and I want to share my portal login with my advisor.",
} as const;

export const SHARE_EXPIRY_OPTIONS = [
  { days: 3, label: "3 days" }, { days: 7, label: "7 days" }, { days: 14, label: "14 days" }, { days: 30, label: "30 days" },
] as const;
export const MAX_SHARE_DAYS = 30;

export function expiryFor(days: number, now: Date | string): string | null {
  if (!Number.isInteger(days) || days < 1 || days > MAX_SHARE_DAYS) return null;
  return new Date(new Date(now).getTime() + days * 86_400_000).toISOString();
}

export interface ShareInput { username: string; password: string; consent: boolean; days: number }
export function validateShare(i: ShareInput): string | null {
  if (!i.consent) return "Please confirm you understand before sharing.";
  if (!i.username.trim() || !i.password) return "Enter the portal username and password you want to share.";
  if (expiryFor(i.days, new Date()) === null) return `Choose an expiry up to ${MAX_SHARE_DAYS} days.`;
  return null;
}
