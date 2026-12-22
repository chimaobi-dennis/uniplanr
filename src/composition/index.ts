/**
 * Composition root (WS-Z). The one place that wires modules to each other:
 * AI handlers and the billing budget port. Call `bootstrap()` once per server process (see src/instrumentation.ts)
 * and from server actions that need the AI handlers (it is idempotent).
 */
import { registerAiHandlers } from "./ai-handlers";

export function bootstrap(): void {
  registerAiHandlers();
}
export { registerAiHandlers };
