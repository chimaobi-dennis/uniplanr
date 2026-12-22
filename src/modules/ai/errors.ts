export type ErrorClass =
  | "rate_limit"
  | "overloaded"
  | "timeout"
  | "auth"
  | "invalid_request"
  | "content"
  | "unknown";

/** Classes that mean the model/provider is unhealthy (feed the circuit breaker). */
export const INFRA_CLASSES: ReadonlySet<ErrorClass> = new Set([
  "rate_limit",
  "overloaded",
  "timeout",
  "auth",
  "unknown",
]);

/** Classes worth one retry on the same model before falling back. */
export const RETRY_SAME_MODEL: ReadonlySet<ErrorClass> = new Set(["rate_limit", "overloaded", "timeout"]);

export class ProviderError extends Error {
  constructor(
    public readonly errorClass: ErrorClass,
    message: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export type GatewayErrorCode =
  | "AI_DISABLED"
  | "UNKNOWN_TASK"
  | "NO_HANDLER"
  | "NO_ROUTE"
  | "NO_AVAILABLE_MODEL"
  | "BUDGET_EXCEEDED"
  | "ALL_MODELS_FAILED"
  | "INVALID_INPUT"
  | "INVALID_OUTPUT"
  | "STREAM_INTERRUPTED"
  | "ROUTE_INVALID";

export class GatewayError extends Error {
  constructor(
    public readonly code: GatewayErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

/** Map anything thrown by an adapter or the AI SDK onto an error class. Never inspects prompts. */
export function classifyError(err: unknown): ErrorClass {
  if (err instanceof ProviderError) return err.errorClass;
  const e = err as { name?: string; statusCode?: number; status?: number; message?: string; cause?: unknown };
  const name = e?.name ?? "";
  const status = e?.statusCode ?? e?.status;
  if (name === "AbortError" || name === "TimeoutError" || /timed? ?out|ETIMEDOUT/i.test(e?.message ?? "")) return "timeout";
  if (status === 429) return "rate_limit";
  if (status === 401 || status === 403) return "auth";
  if (status === 529 || status === 503 || status === 502 || status === 500 || status === 504) return "overloaded";
  if (status === 400 || status === 404 || status === 413 || status === 422) return "invalid_request";
  if (e?.cause && e.cause !== err) return classifyError(e.cause);
  return "unknown";
}
