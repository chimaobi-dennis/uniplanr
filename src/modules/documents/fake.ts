import type { DocumentsApi } from "./api";
import type { DocumentsDeps } from "./ports";
import { createTestKit } from "./testkit";
import { createDocumentsService } from "./service";
import { getBilling } from "../billing";
import { getCatalog } from "../catalog";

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
  // Editions: the synthetic ones used by this module's own tests, else whatever the shared catalogue knows.
  const catalog: DocumentsDeps["catalog"] = {
    async getEdition(id) { return (await kit.deps.catalog.getEdition(id)) ?? (await getCatalog().getEdition(id)); },
    async listKnownNames() {
      const own = await kit.deps.catalog.listKnownNames();
      const page = await getCatalog().searchEditions({}, { limit: 200 });
      return { universities: [...new Set([...own.universities, ...page.items.map((v) => v.university.name)])], programmes: [...new Set([...own.programmes, ...page.items.map((v) => v.program.name)])] };
    },
  };
  return createDocumentsService({ ...kit.deps, billing, catalog });
}
