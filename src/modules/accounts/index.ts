import { selectModule } from "../_shared/select";
import { createAccountsFake } from "./fake";
import { createAccountsReal } from "./real";
export type { AccountsApi } from "./api";
export { createAccountsFake } from "./fake";
export { fixtureProfile, fixtureSession } from "./fixtures";
export const getAccounts = selectModule("accounts", { fake: () => createAccountsFake(), real: createAccountsReal });
