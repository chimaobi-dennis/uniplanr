import { selectModule } from "../_shared/select";
import { createBillingFake } from "./fake";
import { createBillingReal } from "./real";
export type { BillingApi, ConsumeDocumentSlotInput } from "./api";
export { createBillingFake } from "./fake";
export { fixtureEntitlements, fixturePlans } from "./fixtures";
export const getBilling = selectModule("billing", { fake: () => createBillingFake(), real: createBillingReal });
