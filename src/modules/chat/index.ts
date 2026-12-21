import { selectModule } from "../_shared/select";
import { createChatFake } from "./fake";
import { createChatReal } from "./real";
export type { ChatApi } from "./api";
export { createChatFake } from "./fake";

export const getChat = selectModule("chat", { fake: () => createChatFake(), real: createChatReal });
