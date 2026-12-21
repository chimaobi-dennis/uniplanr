import { getAccounts } from "../accounts";
import { getBilling } from "../billing";
import { getCatalog } from "../catalog";
import { getDocuments } from "../documents";
import { getGuides } from "../guides";
import { getKnowledge } from "../knowledge";
import { getMatching } from "../matching";
import { getNotifications } from "../notifications";
import { getAi } from "../ai";
import type { ChatApi } from "./api";
import { createAiLlm } from "./llm";
import { createChatService } from "./service";
import { createMemoryStore } from "./store";

void getAi;
let store: ReturnType<typeof createMemoryStore> | undefined;
/** Wires the real chat onto the other modules' public APIs (each resolves to its own fake or real implementation). */
export function createChatReal(): ChatApi {
  store ??= createMemoryStore(); // TODO(WS-A): Prisma-backed ConversationStore
  return createChatService({
    llm: createAiLlm(), accounts: getAccounts(), billing: getBilling(), catalog: getCatalog(), matching: getMatching(),
    guides: getGuides(), knowledge: getKnowledge(), documents: getDocuments(), notifications: getNotifications(), store,
  });
}
