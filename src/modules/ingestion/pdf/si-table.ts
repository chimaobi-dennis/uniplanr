import { normaliseName } from "../text";

export interface SiRow {
  university: string;
  programName: string;
  programCode: string | null;
  credits: number | null;
  notes: string | null;
  page: number | null;
}

export interface SiParseResult {
  rows: SiRow[];
  unparsedLines: { page: number | null; text: string }[];
}

/** Injected AI fallback (task `scholarship.extract`) for lines the parser cannot read. */
export type SiAiFallback = (lines: { page: number | null; text: string }[]) => Promise<SiRow[]>;

const CODE = /\b([A-Z]{2,5}-[A-Z]?\d{3,6})\b/;

/**
 * Deterministic parse of text extracted from an SI PDF. Supports tab, pipe or 2+ space separated columns:
 *   University | Programme | [Code] | Credits | [Notes]
 * University headings (a line with no columns followed by rows) carry down to the next rows.
 * `# page N` / form-feed lines mark pages.
 */
export function parseSiTableText(text: string): SiParseResult {
  const rows: SiRow[] = [];
  const unparsed: { page: number | null; text: string }[] = [];
  let page: number | null = 1;
  let heading: string | null = null;
  let headerSeen = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\f/g, "").trim();
    if (rawLine.includes("\f")) page = (page ?? 1) + 1;
    if (!line) continue;
    const pm = /^#\s*page\s+(\d+)/i.exec(line);
    if (pm) {
      page = Number(pm[1]);
      continue;
    }
    const cols = line.split(/\t|\s*\|\s*|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (/^university\b/i.test(cols[0] ?? "") && /programme|program/i.test(cols[1] ?? "")) {
      headerSeen = true;
      continue;
    }
    if (cols.length === 1) {
      // a heading (university name) or noise
      if (/^[\p{L}][\p{L} .,'’&-]{3,}$/u.test(cols[0]) && !/\d/.test(cols[0])) { heading = cols[0]; headerSeen = false; }
      else unparsed.push({ page, text: line });
      continue;
    }
    const credIdx = cols.findIndex((c, i) => i >= 1 && /^\d{2,3}(?:[.,]\d)?(?:\s*(?:hp|credits?|ects))?$/i.test(c));
    const codeIdx = cols.findIndex((c) => CODE.test(c) && c.length <= 14);
    let uni: string | null;
    let nameIdx: number;
    if (headerSeen || heading === null) {
      uni = cols[0];
      nameIdx = 1;
    } else if (cols.length >= 2 && (credIdx === 1 || codeIdx === 1)) {
      uni = heading;
      nameIdx = 0;
    } else {
      uni = cols[0];
      nameIdx = 1;
    }
    const name = cols[nameIdx];
    if (!uni || !name || !/\p{L}{3}/u.test(uni) || normaliseName(name).length < 3 || /[#?]{2,}/.test(line)) {
      unparsed.push({ page, text: line });
      continue;
    }
    const used = new Set([nameIdx, ...(uni === cols[0] && nameIdx === 1 ? [0] : [])]);
    if (credIdx >= 0) used.add(credIdx);
    if (codeIdx >= 0) used.add(codeIdx);
    const notes = cols.filter((_, i) => !used.has(i)).join("; ") || null;
    rows.push({
      university: uni,
      programName: name,
      programCode: codeIdx >= 0 ? (CODE.exec(cols[codeIdx])?.[1] ?? null) : null,
      credits: credIdx >= 0 ? Number(cols[credIdx].replace(/[^\d.,]/g, "").replace(",", ".")) : null,
      notes,
      page,
    });
  }
  return { rows, unparsedLines: unparsed };
}

export async function parseSiWithFallback(text: string, ai?: SiAiFallback): Promise<SiParseResult & { aiUsed: boolean }> {
  const det = parseSiTableText(text);
  if (!ai || det.unparsedLines.length === 0) return { ...det, aiUsed: false };
  const extra = await ai(det.unparsedLines);
  return { rows: [...det.rows, ...extra], unparsedLines: [], aiUsed: true };
}
