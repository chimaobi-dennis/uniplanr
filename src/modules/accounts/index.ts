import { selectModule } from "../_shared/select";
import { createAccountsFake } from "./fake";
import { createAccountsReal } from "./real";
export type { AccessSubject, AccountsApi, Identity, LoginInput, LoginResult, RegisterInput } from "./api";
export { createAccountsFake } from "./fake";
export { fixtureProfile, fixtureSession } from "./fixtures";
export { E2E_COOKIE, GUEST_COOKIE, SESSION_COOKIE } from "./context";
export { ROLE_PERMISSIONS, STAFF_ROLES, ADMIN_2FA_ROLES, permissionsFor, hasPermission, isStaff, needsTwoFactor } from "./permissions";
export { DIAL_CODES, toE164 } from "./dial-codes";
export type { DataParticipant } from "./types";
export const getAccounts = selectModule("accounts", { fake: () => createAccountsFake(), real: createAccountsReal });

/** E2E only (WS-Q): the fake mailer outbox of the real (cookie-based) service. Callers must gate on E2E_AUTH. */
export { configureAccounts, type ConfigureAccountsDeps } from "./real";
export { e2eOutbox, e2eSeedUser } from "./e2e";

export { seedOwner, type SeedOwnerInput } from "./owner";
