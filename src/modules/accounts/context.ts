/** Cookie names. The e2e cookie is honoured only when E2E_AUTH=1 and NODE_ENV !== "production" (WS-Q hook). */
export const SESSION_COOKIE = "uniplanr-session";
export const GUEST_COOKIE = "uniplanr-guest";
export const E2E_COOKIE = "uniplanr-e2e-session";

export interface CookieOptions { maxAgeSeconds: number }

/** Request-scoped cookie access. Next adapter: `next-context.ts`. Tests use `createMemoryContext()`. */
export interface RequestContext {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string, opts: CookieOptions): Promise<void>;
  delete(name: string): Promise<void>;
  ip?(): Promise<string | undefined>;
}

export function createMemoryContext(initial: Record<string, string> = {}, ip = "203.0.113.7"): RequestContext & { jar: Map<string, string> } {
  const jar = new Map(Object.entries(initial));
  return {
    jar,
    async get(n) { return jar.get(n); },
    async set(n, v) { jar.set(n, v); },
    async delete(n) { jar.delete(n); },
    async ip() { return ip; },
  };
}
