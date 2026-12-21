import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { CaseSchema, type EvalCase } from "./types";

/** Load .jsonl (one object per line; blank lines and `//` comment lines ignored) or .json (array). Validates with Zod. */
export function loadDataset(path: string): EvalCase[] {
  const raw = readFileSync(path, "utf8");
  const ext = extname(path).toLowerCase();
  let rows: unknown[];
  if (ext === ".jsonl") {
    rows = raw
      .split(/\r?\n/)
      .map((l, i) => ({ l: l.trim(), n: i + 1 }))
      .filter(({ l }) => l && !l.startsWith("//"))
      .map(({ l, n }) => {
        try {
          return JSON.parse(l);
        } catch (e) {
          throw new Error(`${path}:${n}: invalid JSON (${(e as Error).message})`);
        }
      });
  } else if (ext === ".json") {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error(`${path}: expected a JSON array of cases`);
    rows = parsed;
  } else {
    throw new Error(`${path}: unsupported dataset extension ${ext} (use .jsonl or .json)`);
  }
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const r = CaseSchema.safeParse(row);
    if (!r.success) throw new Error(`${path}: case #${i + 1} invalid: ${r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`);
    if (seen.has(r.data.id)) throw new Error(`${path}: duplicate case id "${r.data.id}"`);
    seen.add(r.data.id);
    return r.data;
  });
}
