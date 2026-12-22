import { ProviderError, type ErrorClass } from "../errors";
import type { GenerateRequest, GenerateResult, ProviderAdapter, StreamPart } from "./types";

export type FakeResponse = { text: string; inputTokens?: number; outputTokens?: number; delayMs?: number };
export type FakeScript = (req: GenerateRequest, callIndex: number) => FakeResponse | Promise<FakeResponse>;

const approxTokens = (s: string) => Math.max(1, Math.ceil(s.length / 4));

/** Deterministic provider for tests and local dev. Behaviour is scripted per provider model id. */
export class FakeProvider implements ProviderAdapter {
  readonly kind = "fake" as const;
  private scripts = new Map<string, FakeScript>();
  readonly calls: Array<{ providerModelId: string; at: number }> = [];
  private counts = new Map<string, number>();

  /** Always answer with this text. */
  respond(providerModelId: string, text: string | ((req: GenerateRequest) => string), extra: Partial<FakeResponse> = {}) {
    this.scripts.set(providerModelId, (req) => ({ text: typeof text === "function" ? text(req) : text, ...extra }));
    return this;
  }
  /** Always fail with this class. */
  fail(providerModelId: string, errorClass: ErrorClass, status?: number) {
    this.scripts.set(providerModelId, () => { throw new ProviderError(errorClass, `fake ${errorClass}`, status); });
    return this;
  }
  /** Never answer until aborted (a hung upstream). */
  hang(providerModelId: string) {
    this.scripts.set(providerModelId, (req) => new Promise((_, reject) => {
      const onAbort = () => reject(new ProviderError("timeout", "fake hang aborted"));
      if (req.signal?.aborted) onAbort(); else req.signal?.addEventListener("abort", onAbort, { once: true });
    }));
    return this;
  }
  script(providerModelId: string, s: FakeScript) { this.scripts.set(providerModelId, s); return this; }
  callsTo(providerModelId: string) { return this.calls.filter((c) => c.providerModelId === providerModelId).length; }

  private async next(req: GenerateRequest): Promise<FakeResponse> {
    this.calls.push({ providerModelId: req.providerModelId, at: Date.now() });
    const n = this.counts.get(req.providerModelId) ?? 0;
    this.counts.set(req.providerModelId, n + 1);
    const script = this.scripts.get(req.providerModelId);
    const r = script ? await script(req, n) : { text: "{}" };
    if (r.delayMs) await new Promise((res) => setTimeout(res, r.delayMs));
    return r;
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const r = await this.next(req);
    const inChars = (req.system ?? "") + req.messages.map((m) => m.content).join("");
    return { text: r.text, inputTokens: r.inputTokens ?? approxTokens(inChars), outputTokens: r.outputTokens ?? approxTokens(r.text) };
  }

  async *stream(req: GenerateRequest): AsyncIterable<StreamPart> {
    const r = await this.next(req);
    const words = r.text.split(/(?<=\s)/);
    for (const w of words) yield { type: "text", delta: w };
    const inChars = (req.system ?? "") + req.messages.map((m) => m.content).join("");
    yield { type: "usage", inputTokens: r.inputTokens ?? approxTokens(inChars), outputTokens: r.outputTokens ?? approxTokens(r.text) };
  }

  async ping() { /* always healthy unless scripted otherwise */ }
}
