import { selectModule } from "../_shared/select";
import { createAdminFake } from "./fake";
import { createAdminReal } from "./real";
export type { AdminApi } from "./api";
export { createAdminFake } from "./fake";

export const getAdmin = selectModule("admin", { fake: () => createAdminFake(), real: createAdminReal });
