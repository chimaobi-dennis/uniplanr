const OPEN = "<tool_call>";
const CLOSE = "</tool_call>";

/** Incremental filter: forwards user-visible text, withholds anything from a possible `<tool_call>` onward. */
export class ToolCallFilter {
  private buf = "";
  private emitted = 0;
  /** Feed a delta; returns the text that is safe to show now. */
  push(delta: string): string {
    this.buf += delta;
    const idx = this.buf.indexOf(OPEN);
    let safeEnd: number;
    if (idx >= 0) safeEnd = idx;
    else {
      safeEnd = this.buf.length;
      for (let k = Math.min(OPEN.length - 1, this.buf.length); k > 0; k--) if (OPEN.startsWith(this.buf.slice(-k))) { safeEnd = this.buf.length - k; break; }
    }
    const out = this.buf.slice(this.emitted, Math.max(safeEnd, this.emitted));
    this.emitted = Math.max(safeEnd, this.emitted);
    return out;
  }
  /** Final flush: any held-back partial tag that never became a tool call is plain text. */
  finish(): { text: string; call: { name: string; input: unknown } | null; malformed: boolean; visible: string } {
    const idx = this.buf.indexOf(OPEN);
    let rest = "";
    if (idx < 0) { rest = this.buf.slice(this.emitted); this.emitted = this.buf.length; return { text: this.buf, call: null, malformed: false, visible: rest }; }
    const visibleText = this.buf.slice(0, idx).trimEnd();
    const body = this.buf.slice(idx + OPEN.length);
    const end = body.indexOf(CLOSE);
    const json = (end >= 0 ? body.slice(0, end) : body).trim();
    try {
      const o = JSON.parse(json) as { name?: unknown; input?: unknown };
      if (typeof o.name !== "string") return { text: visibleText, call: null, malformed: true, visible: "" };
      return { text: visibleText, call: { name: o.name, input: o.input ?? {} }, malformed: false, visible: "" };
    } catch { return { text: visibleText, call: null, malformed: true, visible: "" }; }
  }
}
