import type { Entitlements, ProfileCompleteness, ProfilePatch, StudentProfile } from "@/contracts";

/** Fields the onboarding needs, in the order the agent asks for them. Used for "ask only what is missing". */
export function profileMissing(p: StudentProfile | null): ProfileCompleteness {
  const checks: [string, boolean][] = [
    ["highest degree level", !!p?.academic.highestDegree?.level],
    ["degree field", !!p?.academic.highestDegree?.field],
    ["grade (with scale)", !!p?.academic.grade],
    ["English test result or plan", (p?.academic.languageTests.length ?? 0) > 0],
    ["work experience", !!p?.academic.workExperience],
    ["nationality", !!p?.personal.nationality],
    ["budget or funding need", !!p?.preferences.budget],
    ["interests or desired fields", (p?.preferences.desiredFields.length ?? 0) + (p?.preferences.interestKeywords.length ?? 0) > 0],
    ["target intake", !!p?.preferences.targetIntake],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([n]) => n);
  return { score: Math.round(((checks.length - missing.length) / checks.length) * 100), missing };
}

/** Enough to run matching without guessing. */
export function readyToMatch(p: StudentProfile | null): boolean {
  return !!(p?.academic.highestDegree?.level && p.academic.highestDegree.field && p.academic.grade && p.academic.languageTests.length);
}

export function isEmptyPatch(patch: ProfilePatch): boolean {
  return !Object.values(patch).some((v) => v && Object.keys(v).length > 0);
}

/** Anonymous visitors are on the Free plan; same shape as billing's answer. */
export function freeEntitlements(userId: string, now: Date): Entitlements {
  const reset = new Date(now.getTime() + 30 * 86_400_000).toISOString();
  return {
    userId, plan: "free", periodEndsAt: null, aiAccessMode: "open",
    features: { scholarshipMatching: false, aiDocuments: true, advisor: false, documentReview: false }, // Free = the one lifetime starter document
    aiBudget: { limitMicroUsd: 500_000, usedMicroUsd: 0, remainingMicroUsd: 500_000, resetsAt: reset, exhausted: false },
    documents: { limit: 1, used: 0, remaining: 1, resetsAt: reset, revisionsPerDocument: 1 },
    channels: { email: true, inApp: true, sms: false, smsMonthlyCap: 0, smsUsed: 0, smsResetsAt: reset },
  };
}
