export interface BreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
  now: () => number;
  /** Called once when a model's breaker opens. Hook this to admin alerts (WS-K/WS-J). */
  onOpen?: (modelId: string, info: { failures: number; cooldownMs: number }) => void;
}

type State = { failures: number; openedAt: number | null; probing: boolean };

/** Per-model circuit breaker: closed -> open (cooldown) -> half-open (single probe) -> closed. */
export class CircuitBreaker {
  private s = new Map<string, State>();
  constructor(private o: BreakerOptions) {}

  private get(id: string): State {
    let st = this.s.get(id);
    if (!st) this.s.set(id, (st = { failures: 0, openedAt: null, probing: false }));
    return st;
  }

  /** May this model take a call now? In half-open state only one caller gets through. */
  tryAcquire(id: string): boolean {
    const st = this.get(id);
    if (st.openedAt === null) return true;
    if (this.o.now() - st.openedAt < this.o.cooldownMs) return false;
    if (st.probing) return false;
    st.probing = true;
    return true;
  }

  isOpen(id: string): boolean {
    const st = this.get(id);
    return st.openedAt !== null && this.o.now() - st.openedAt < this.o.cooldownMs;
  }

  success(id: string) {
    this.s.set(id, { failures: 0, openedAt: null, probing: false });
  }

  failure(id: string) {
    const st = this.get(id);
    const wasProbe = st.probing;
    st.probing = false;
    st.failures += 1;
    if (wasProbe || (st.openedAt === null && st.failures >= this.o.failureThreshold)) {
      const firstOpen = st.openedAt === null;
      st.openedAt = this.o.now();
      if (firstOpen) this.o.onOpen?.(id, { failures: st.failures, cooldownMs: this.o.cooldownMs });
    }
  }

  /** Admin view for the health page. */
  snapshot(): Array<{ modelId: string; open: boolean; failures: number; reopensAt: number | null }> {
    return [...this.s.entries()].map(([modelId, st]) => ({
      modelId, open: this.isOpen(modelId), failures: st.failures,
      reopensAt: st.openedAt === null ? null : st.openedAt + this.o.cooldownMs,
    }));
  }

  reset(id: string) { this.s.delete(id); }
}
