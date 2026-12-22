import { generateText, streamText, type LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { ProviderError } from "../errors";
import type { AdapterResolver, GenerateRequest, GenerateResult, ProviderAdapter, StreamPart } from "./types";
import type { ProviderRecord } from "../types";

type ModelFactory = (req: GenerateRequest) => LanguageModel;

/** Shared AI SDK plumbing. Retries are the gateway's job, so the SDK's own are off. */
class AiSdkAdapter implements ProviderAdapter {
  constructor(readonly kind: "anthropic" | "openrouter", private readonly model: ModelFactory) {}

  private opts(req: GenerateRequest) {
    const timeout = AbortSignal.timeout(req.timeoutMs);
    return {
      model: this.model(req),
      system: req.system,
      messages: req.messages,
      maxOutputTokens: req.maxOutputTokens,
      temperature: req.temperature,
      maxRetries: 0,
      abortSignal: req.signal ? AbortSignal.any([req.signal, timeout]) : timeout,
    };
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const r = await generateText(this.opts(req));
    return { text: r.text, inputTokens: r.usage.inputTokens ?? 0, outputTokens: r.usage.outputTokens ?? 0 };
  }

  async ping(providerModelId: string, retention: ProviderRecord["retention"]): Promise<void> {
    await this.generate({ providerModelId, messages: [{ role: "user", content: "ping" }], maxOutputTokens: 8, timeoutMs: 15_000, retention });
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamPart> {
    let streamError: unknown;
    const r = streamText({ ...this.opts(req), onError: ({ error }) => { streamError = error; } });
    for await (const delta of r.textStream) yield { type: "text", delta };
    if (streamError) throw streamError;
    const u = await r.usage;
    yield { type: "usage", inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0 };
  }
}

export function createAnthropicAdapter(apiKey: string): ProviderAdapter {
  const provider = createAnthropic({ apiKey });
  return new AiSdkAdapter("anthropic", (req) => provider(req.providerModelId));
}

export function createOpenRouterAdapter(apiKey: string): ProviderAdapter {
  const provider = createOpenRouter({ apiKey });
  return new AiSdkAdapter("openrouter", (req) =>
    provider.chat(req.providerModelId, {
      provider: {
        // Retention flags from the provider record: deny training/logging at upstream hosts when asked.
        data_collection: req.retention.noTraining ? "deny" : "allow",
        ...(req.retention.zeroRetention ? { zdr: true } : {}),
        allow_fallbacks: false,
      },
    }),
  );
}

/**
 * Production resolver: reads the key from the env var NAMED by the provider record. Missing key => no adapter
 * (the gateway then skips that provider's models). The fake provider is never resolved here.
 */
export function createEnvAdapterResolver(env: Record<string, string | undefined> = process.env): AdapterResolver {
  const cache = new Map<string, ProviderAdapter>();
  return (p: ProviderRecord) => {
    if (p.kind === "fake" || !p.keyEnvName) return null;
    const key = env[p.keyEnvName];
    if (!key) return null;
    const cacheKey = `${p.id}:${p.keyEnvName}`;
    let a = cache.get(cacheKey);
    if (!a) {
      a = p.kind === "anthropic" ? createAnthropicAdapter(key) : createOpenRouterAdapter(key);
      cache.set(cacheKey, a);
    }
    return a;
  };
}

export { ProviderError };
