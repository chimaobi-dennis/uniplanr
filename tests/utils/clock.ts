/** Deterministic clock. Inject `clock.now` wherever a module accepts a `now()`; never read Date.now in tests. */
export interface TestClock {
  now(): Date;
  nowMs(): number;
  set(to: Date | string | number): void;
  advance(ms: number): void;
  advanceDays(days: number): void;
}

export function createClock(start: Date | string | number = "2026-01-15T09:00:00.000Z"): TestClock {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    nowMs: () => t,
    set: (to) => void (t = new Date(to).getTime()),
    advance: (ms) => void (t += ms),
    advanceDays: (d) => void (t += d * 86_400_000),
  };
}
