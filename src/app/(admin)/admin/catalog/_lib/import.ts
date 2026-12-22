import { ProgramEditionSchema, type ProgramEdition } from "@/contracts";

export interface ImportRowResult { row: number; ok: boolean; errors: string[]; edition?: ProgramEdition }
export interface ImportReport { total: number; valid: number; invalid: number; rows: ImportRowResult[]; dryRun: true }

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { cur.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      cur.push(field); field = "";
      if (cur.some((x) => x !== "")) rows.push(cur);
      cur = [];
    } else field += c;
  }
  cur.push(field);
  if (cur.some((x) => x !== "")) rows.push(cur);
  const [head, ...rest] = rows;
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** CSV columns are dotted paths: `deadlines.application.at`. */
export function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) {
    if (typeof o[p] !== "object" || o[p] === null) o[p] = {};
    o = o[p] as Record<string, unknown>;
  }
  o[parts[parts.length - 1]] = value;
}

function getPath(o: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], o);
}

function coerce(prev: unknown, v: string): unknown {
  if (typeof prev === "number") return Number(v);
  if (typeof prev === "boolean") return v === "true";
  return v;
}

const FORBIDDEN_COLUMNS = new Set(["reviewStatus", "programId"]);

/**
 * Import corrections from CSV/JSON. ALWAYS a dry run: it returns a validated per-row report. Applying is a separate guarded
 * action that stores valid rows as DRAFT only (never published). Unknown ids are errors: import never creates look-alikes.
 */
export function dryRunImport(format: "csv" | "json", text: string, existing: Map<string, ProgramEdition>): ImportReport {
  let patches: Record<string, unknown>[];
  try {
    patches = format === "json" ? (JSON.parse(text) as Record<string, unknown>[]) : parseCsv(text);
    if (!Array.isArray(patches)) throw new Error("JSON must be an array of edition patches");
  } catch (e) {
    return { total: 1, valid: 0, invalid: 1, dryRun: true, rows: [{ row: 1, ok: false, errors: [`Could not parse ${format}: ${(e as Error).message}`] }] };
  }
  const rows = patches.map((p, i): ImportRowResult => {
    const id = typeof p.id === "string" ? p.id : "";
    if (!id) return { row: i + 1, ok: false, errors: ["Missing id column"] };
    const base = existing.get(id);
    if (!base) return { row: i + 1, ok: false, errors: [`Unknown edition id ${id}; import never creates editions`] };
    const draft = structuredClone(base) as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(p)) {
      if (k === "id") continue;
      if (FORBIDDEN_COLUMNS.has(k)) return { row: i + 1, ok: false, errors: [`${k} cannot be changed by import`] };
      setPath(draft, k, format === "csv" && typeof v === "string" ? coerce(getPath(base, k), v) : v);
    }
    const parsed = ProgramEditionSchema.safeParse(draft);
    if (!parsed.success) return { row: i + 1, ok: false, errors: parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`) };
    return { row: i + 1, ok: true, errors: [], edition: { ...parsed.data, reviewStatus: "draft" } };
  });
  const valid = rows.filter((r) => r.ok).length;
  return { total: rows.length, valid, invalid: rows.length - valid, rows, dryRun: true };
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(getPath(r, c))).join(","))].join("\n");
}
