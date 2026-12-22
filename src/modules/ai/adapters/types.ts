import type { ProviderRecord } from "../types";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GenerateRequest {
  providerModelId: string;
  system?: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  temperature?: number;
  timeoutMs: number;
  signal?: AbortSignal;
  retention: ProviderRecord["retention"];
}

export interface GenerateResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export type StreamPart =
  | { type: "text"; delta: string }
  | { type: "usage"; inputTokens: number; outputTokens: number };

/**
 * One implementation per provider. Adapters only translate: no routing, retries, validation or metering
 * (the gateway owns those). Errors may be thrown raw; the gateway classifies them.
 */
export interface ProviderAdapter {
  readonly kind: ProviderRecord["kind"];
  generate(req: GenerateRequest): Promise<GenerateResult>;
  stream(req: GenerateRequest): AsyncIterable<StreamPart>;
  /** Cheap liveness probe for the health page; may be omitted. */
  ping?(providerModelId: string, retention: ProviderRecord["retention"]): Promise<void>;
}

/** Resolves a provider record to an adapter. The key is read from env by name here, nowhere else. */
export type AdapterResolver = (provider: ProviderRecord) => ProviderAdapter | null | Promise<ProviderAdapter | null>;
