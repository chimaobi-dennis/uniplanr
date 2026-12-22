/** Small in-memory sliding-window limiter for the chat route (E5). TODO: shared store when running multi-instance. */
export function createRateLimiter(max = 20, windowMs = 60_000, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(t); hits.set(key, recent);
    return true;
  };
}
