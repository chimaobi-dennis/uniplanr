import { notImplemented } from "../_shared/select";
import type { ChatApi } from "./api";
import { configuredChat } from "./configure";

/** The real chat exists once the composition root ran `configureChat(deps)`. Before that there is nothing to build it from. */
export function createChatReal(): ChatApi {
  const c = configuredChat();
  if (c) return c;
  return notImplemented("chat (configureChat has not run; the composition root must call it, or set MODULE_CHAT=fake)");
}
