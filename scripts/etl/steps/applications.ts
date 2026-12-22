import { isInFlight, mapApplication, mapTrack } from "../mapping/enums";
import { buildPortalAccessInput } from "../mapping/redact";
import type { EtlStep } from "../types";
import { str } from "../util";
import { runRowStep, track } from "./shared";

/**
 * applications -> guide (+ stage-derived completed steps). Portal logins go ONLY into portal_access, and only
 * for in-flight concierge cases; the plaintext is encrypted by the injected `encrypt` and never stored in data/reports.
 */
export const applicationsStep: EtlStep = {
  name: "applications",
  legacyTable: "applications",
  run: (ctx) =>
    runRowStep(ctx, "guide", "applications", async (row, result) => {
      const app = mapApplication({ status: row.status as never, stage: row.stage as never, progress: row.progress as never });
      const trk = mapTrack({ track: row.track as never, paymentId: row.payment_id as never });
      track(result, app); track(result, trk);
      const inFlight = isInFlight(trk.value, app.value);
      const legacyId = String(row.id);
      const login = buildPortalAccessInput({
        inFlight, legacyApplicationId: legacyId,
        login: str(row, "application_login"), password: str(row, "application_password"),
      });
      let portalAccess: { keyId: string; notifyStudent: true } | null = null;
      if (login) {
        if (!ctx.encrypt) { result.flags["portal_access_skipped_no_encrypt"] = (result.flags["portal_access_skipped_no_encrypt"] ?? 0) + 1; }
        else {
          const enc = await ctx.encrypt(login.plaintext);
          await ctx.sink.upsert("portal_access", legacyId, enc.keyId + ":" + enc.ciphertext.length, { legacyApplicationId: legacyId, keyId: enc.keyId, ciphertextBytes: enc.ciphertext.length, ciphertext: enc.ciphertext });
          portalAccess = { keyId: enc.keyId, notifyStudent: true };
        }
      } else if (str(row, "application_login")) {
        result.flags["portal_login_purged"] = (result.flags["portal_login_purged"] ?? 0) + 1; // not in flight: dropped
      }
      return {
        kind: "migrate",
        data: {
          userLegacyId: String(row.user_id), status: app.value.guideStatus, stage: app.value.stage, completedStages: app.value.completedStages,
          planKey: trk.value.planKey, advisorGuided: trk.value.advisorGuided, inFlight, portalAccess,
          createdAt: row.created_at ?? null,
        },
      };
    }),
};
