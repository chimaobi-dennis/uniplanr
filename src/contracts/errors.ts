import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "validation_failed",
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "rate_limited",
  "entitlement_required", // feature not in the caller's plan; carries an upgrade hint
  "budget_exhausted", // AI budget used up; degrade gracefully, never cut mid-answer
  "provider_unavailable", // external adapter failed after fallbacks
  "stale_knowledge", // answer would rely on an entry past its verify-by date
  "ai_disabled",
  "internal",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const UpgradeHintSchema = z.object({
  feature: z.string(),
  requiredPlan: z.enum(["pro", "premium"]),
  message: z.string(),
});
export type UpgradeHint = z.infer<typeof UpgradeHintSchema>;

/** Wire shape for any failed service call or API response. No PII in `message`. */
export const ErrorBodySchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
  upgrade: UpgradeHintSchema.optional(),
  retryable: z.boolean().default(false),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;
  readonly upgrade?: UpgradeHint;
  readonly retryable: boolean;
  constructor(
    code: ErrorCode,
    message: string,
    opts: { details?: Record<string, unknown>; upgrade?: UpgradeHint; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = opts.details;
    this.upgrade = opts.upgrade;
    this.retryable = opts.retryable ?? false;
  }
  toBody(): ErrorBody {
    return { code: this.code, message: this.message, details: this.details, upgrade: this.upgrade, retryable: this.retryable };
  }
}

/** Result type for service calls that can fail in expected ways. */
export type Result<T, E = ErrorBody> = { ok: true; value: T } | { ok: false; error: E };
export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E = ErrorBody>(error: E): Result<never, E> => ({ ok: false, error });
