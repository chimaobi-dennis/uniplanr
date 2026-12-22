import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const FORBIDDEN = [/animate-spin/, /\b(LoaderCircle|Loader2|LoaderPinwheel|Loader)\b/, /\bSpinner\b/, /border-t-transparent/];
const SKIP = /\.test\.tsx?$/;

describe("loading states", () => {
  it("has no spinner anywhere in src (use skeletons)", () => {
    const hits: string[] = [];
    for (const file of walk(join(process.cwd(), "src")).filter((f) => /\.(tsx?|css)$/.test(f) && !SKIP.test(f))) {
      const text = readFileSync(file, "utf8");
      for (const re of FORBIDDEN) if (re.test(text)) hits.push(`${file}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it("has no bare full-page 'Loading…' text in a loading.tsx", () => {
    const hits = walk(join(process.cwd(), "src"))
      .filter((f) => /loading\.tsx$/.test(f))
      .filter((f) => /["'>]\s*Loading(…|\.\.\.)\s*["'<]/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
