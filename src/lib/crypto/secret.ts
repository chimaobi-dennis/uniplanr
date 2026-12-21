import { inspect } from "node:util";

const REDACTED = "[REDACTED]";

/**
 * Redacting wrapper for sensitive strings. It cannot be logged, stringified or
 * serialised by accident: every implicit conversion yields "[REDACTED]".
 * The only way to the value is the explicit `reveal()` call.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [inspect.custom](): string {
    return REDACTED;
  }

  get length(): number {
    return this.#value.length;
  }
}

const SENSITIVE_KEY =
  /pass(word)?|secret|token|api[-_]?key|authorization|credential|private[-_]?key|signature|cvv|vault/i;

/** Deep-copy a value for logging, masking secrets by type and by key name. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (value instanceof Secret) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    if (value instanceof Date) return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? REDACTED : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}
