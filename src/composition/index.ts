/**
 * Composition glue (WS-Z). The container (src/server/container.ts, WS-R) resolves and configures every module;
 * this file adds what no single module owns: AI task handlers, registered once per process.
 * `bootstrap()` is called from src/instrumentation.ts at server start and, idempotently, by server actions that need it.
 */
import { registerAiHandlers } from "./ai-handlers";

export function bootstrap(): void {
  registerAiHandlers();
}

/** Server start: build the container (configures real modules, enforces the production guard), then register handlers. */
let started: Promise<void> | undefined;
/** Idempotent per process: the instrumentation hook, the proxy and render workers can all call it. */
export function startServer(): Promise<void> {
  return (started ??= start());
}
async function start(): Promise<void> {
  const { getContainer } = await import("@/server/container");
  try {
    await getContainer();
  } catch (e) {
    // The guard refuses a production start with fakes or in-memory persistence: that must stop the server.
    if (process.env.APP_ENV === "production" || (!process.env.APP_ENV && process.env.NODE_ENV === "production")) throw e;
    console.error("[composition] container failed, continuing in non-production:", e instanceof Error ? e.message : e);
  }
  bootstrap();
}
export { registerAiHandlers };
