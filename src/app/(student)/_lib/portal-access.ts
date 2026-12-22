import { getPortalVault } from "@/modules/billing";
import { PORTAL_SHARING_CONSENT_VERSION, expiryFor, validateShare, type ShareInput } from "./sharing";
import { currentShare, recordRevoke, recordShare, shareHistory, type PortalShare, type ShareHistoryItem } from "./store";

/**
 * Port to WS-L's PortalVault (src/lib/crypto/vault.ts: share / revoke / reveal / expireDue).
 * The secret goes only to `vault.store`; it is never logged, put in a URL, returned, or kept here.
 * The in-memory adapter below DISCARDS the secret (it exists to exercise the UI flow).
 */
export interface PortalAccessPort {
  store(studentId: string, applicationId: string, login: { username: string; password: string }, opts: { expiresAt: string; consentVersion: string }): Promise<void>;
  delete(studentId: string, applicationId: string): Promise<void>;
}
/** Tests only. Production uses `studentVault`, which stores the login encrypted. */
export const discardingVault: PortalAccessPort = { async store() {}, async delete() {} };

/**
 * The real vault (src/lib/crypto/vault.ts through the billing module): AES-GCM envelope, bound to this student and guide,
 * expiring, revealable only by the student or the assigned advisor. `applicationId` is the student's guide id.
 */
export function studentVault(applicationId: string, vault: ReturnType<typeof getPortalVault> = getPortalVault()): PortalAccessPort {
  return {
    async store(studentId, _app, login, o) {
      await vault.share(studentId, applicationId, login, { expiresAt: new Date(o.expiresAt), consentVersion: o.consentVersion });
    },
    async delete(studentId) { await vault.revoke({ id: studentId, role: "student" }, studentId, applicationId); },
  };
}

export interface ShareStatus { active: PortalShare | undefined; history: ShareHistoryItem[] }
export const APPLICATION_ID = "universityadmissions";

export async function shareStatus(userId: string, now: Date | string = new Date()): Promise<ShareStatus> {
  return { active: await currentShare(userId, now), history: await shareHistory(userId) };
}

export async function shareAccess(userId: string, input: ShareInput, vault: PortalAccessPort = discardingVault, now: Date = new Date(), applicationId: string = APPLICATION_ID): Promise<{ ok: true } | { ok: false; error: string }> {
  const err = validateShare(input);
  if (err) return { ok: false, error: err };
  const expiresAt = expiryFor(input.days, now)!;
  await vault.store(userId, applicationId, { username: input.username.trim(), password: input.password }, { expiresAt, consentVersion: PORTAL_SHARING_CONSENT_VERSION });
  await recordShare(userId, { applicationId, sharedAt: now.toISOString(), expiresAt, consentVersion: PORTAL_SHARING_CONSENT_VERSION });
  return { ok: true };
}

export async function revokeAccess(userId: string, vault: PortalAccessPort = discardingVault, applicationId: string = APPLICATION_ID) {
  await vault.delete(userId, applicationId); // delete first: revoke must remove the stored value immediately
  await recordRevoke(userId);
}
