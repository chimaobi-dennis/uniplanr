import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard (owner requirement): every submit button shows a pending state and cannot be double-clicked, so forms use `SubmitButton`
 * (`useFormStatus`), never a raw `<button>` that submits. A raw button must say `type="button"` (it does not submit), be the
 * design-system Button, or declare `data-pending-managed` (a client `onSubmit` / GET form that owns its own pending state).
 */
const ROOT = path.resolve(process.cwd(), "src");
const SKIP = ["src/generated", "src/components/ui/button.tsx", "src/components/ui/submit-button.tsx"];
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(p) && !/\.test\./.test(p) ? [p] : []; });

function openingTags(src: string): string[] {
  const out: string[] = []; let i = 0;
  for (;;) {
    i = src.indexOf("<button", i); if (i < 0) return out;
    const next = src[i + 7]; if (next && /[\w-]/.test(next)) { i += 7; continue; }
    let depth = 0; let q: string | null = null; let k = i + 7;
    for (; k < src.length; k++) {
      const c = src[k]!;
      if (q) { if (c === q) q = null; } else if ((c === '"' || c === "'") && depth === 0) q = c; else if (c === "{") depth++; else if (c === "}") depth--; else if (c === ">" && depth === 0) break;
    }
    out.push(src.slice(i, k + 1)); i = k + 1;
  }
}

describe("submit buttons", () => {
  it("no raw <button> submits a form: use SubmitButton", () => {
    const offenders: string[] = [];
    for (const f of walk(ROOT)) {
      const rel = path.relative(process.cwd(), f);
      if (SKIP.some((s) => rel.startsWith(s))) continue;
      for (const tag of openingTags(readFileSync(f, "utf8"))) {
        if (/type=["']button["']/.test(tag) || /role=["']tab["']/.test(tag) || /data-pending-managed/.test(tag) || /\{\.\.\.rest\}/.test(tag)) continue;
        offenders.push(`${rel}: ${tag.slice(0, 80)}`);
      }
    }
    expect(offenders, `Use <SubmitButton> from "@/components/ui/submit-button" (or type="button" / data-pending-managed):\n${offenders.join("\n")}`).toEqual([]);
  });
});
