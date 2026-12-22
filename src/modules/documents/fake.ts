import type { DocumentsApi } from "./api";
import type { DocumentsDeps } from "./ports";
import { createTestKit } from "./testkit";
import { createDocumentsService } from "./service";
import { getBilling } from "../billing";

/**
 * In-memory documents module with synthetic neighbours and a scripted offline writer.
 * Plan, usage meter and document slots come from the shared billing module (same source as /settings),
 * so every screen agrees on "N of M left".
 */
export function createDocumentsFake(): DocumentsApi {
  const kit = createTestKit({ plan: "pro" });
  const billing: DocumentsDeps["billing"] = {
    getEntitlements: (u) => getBilling().getEntitlements(u),
    consumeDocumentSlot: (i) => getBilling().consumeDocumentSlot(i),
    checkBudget: (u, e) => getBilling().checkBudget(u, e),
  };
  return createDocumentsService({ ...kit.deps, billing });
}
