import type { ChatToolName, ChatToolResult } from "@/contracts";
export interface Card { tool: ChatToolName; result: ChatToolResult }
export interface UiMessage { id: string; role: "user" | "assistant"; text: string; cards: Card[]; notices: { kind: string; message: string }[]; error?: { message: string; retryable: boolean } }
