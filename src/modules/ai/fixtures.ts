import type { Task } from "@/contracts";
export const fixtureTasks: Task[] = [
  { key: "chat.main", description: "Main chat turn with tools", requires: { tools: true, structuredOutput: false, vision: false, streaming: true }, latencyClass: "interactive", maxOutputTokens: 2048, promptVersion: "fake-1" },
  { key: "profile.extract", description: "Extract profile fields from chat", requires: { tools: false, structuredOutput: true, vision: false, streaming: false }, latencyClass: "standard", maxOutputTokens: 1024, promptVersion: "fake-1" },
  { key: "doc.draft", description: "Draft a document from context", requires: { tools: false, structuredOutput: false, vision: false, streaming: true }, latencyClass: "standard", maxOutputTokens: 4096, promptVersion: "fake-1" },
];
