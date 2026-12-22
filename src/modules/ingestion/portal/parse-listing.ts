import { parse, type HTMLElement } from "node-html-parser";
import { durationYears, parseNumber } from "../text";
import { RawProgram, type Level } from "../types";

const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

function levelOf(text: string): Level {
  const t = text.toLowerCase();
  if (t.includes("master")) return "master";
  if (t.includes("bachelor") || t.includes("first cycle")) return "bachelor";
  if (t.includes("doctoral") || t.includes("phd") || t.includes("third cycle")) return "phd";
  return "other";
}

/** Returns the text after a labelled `<span class="subtitle">Label:</span>`, or from a paragraph starting with the label. */
function labelled(card: HTMLElement, label: string): string {
  for (const p of card.querySelectorAll("p")) {
    const sub = p.querySelector("span.subtitle");
    const text = clean(p.text);
    if (sub && clean(sub.text).toLowerCase() === label.toLowerCase()) return clean(text.slice(clean(sub.text).length));
    if (text.toLowerCase().startsWith(label.toLowerCase())) return clean(text.slice(label.length));
  }
  return "";
}

/** Accepts raw HTML, or the legacy saved JSON `{data: "<html>"}`. */
export function extractHtml(input: string): string {
  const t = input.trimStart();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(input) as { data?: unknown };
      if (typeof j.data === "string") return j.data;
    } catch {
      /* fall through: treat as html */
    }
  }
  return input;
}

export interface ListingParseResult {
  programs: RawProgram[];
  skipped: { index: number; reason: string }[];
  totalCards: number;
}

export interface ParseListingOptions {
  /** Portal listings always carry an application code. University pages and manual pastes may not have one yet (codes are assigned per round). */
  requireCode?: boolean;
}

export function parseListing(input: string, opts: ParseListingOptions = {}): ListingParseResult {
  const requireCode = opts.requireCode ?? true;
  const root = parse(extractHtml(input));
  const cards = root.querySelectorAll("div.searchresultcard");
  const programs: RawProgram[] = [];
  const skipped: { index: number; reason: string }[] = [];

  cards.forEach((card, index) => {
    const name = clean(card.querySelector("h3.headline4")?.text);
    const header = clean(card.querySelector("p.universal_medium")?.text);
    // "120 Credits, Luleå University of Technology, Location: Luleå"
    const credits = /(\d+(?:[.,]\d+)?)\s*Credits/i.exec(header)?.[1];
    const uni = /Credits,\s*(.+?),\s*Location:/i.exec(header)?.[1] ?? "";
    const code = labelled(card, "Application code:");
    if (!name || (requireCode && !code)) {
      skipped.push({ index, reason: !name ? "missing name" : "missing application code" });
      return;
    }
    const creditsN = credits ? Number(credits.replace(",", ".")) : null;
    const levelText = labelled(card, "Level:");
    const window = clean(card.querySelector(".applicable_status p")?.text);
    const firstFee = card.querySelectorAll("p").find((p) => clean(p.text).startsWith("First tuition fee instalment"));
    const totalFee = card.querySelectorAll("p").find((p) => clean(p.text).startsWith("Total tuition fee"));
    const selectBtn = card.querySelector("button.toggleselection");
    const subjects = labelled(card, "Subject Areas:");
    const parsed = RawProgram.safeParse({
      programCode: code,
      name,
      university: clean(uni.replace(/\s*\([^)]*\)\s*$/, "")),
      level: levelOf(levelText),
      levelText,
      language: labelled(card, "Language of instruction:"),
      credits: creditsN,
      durationYears: durationYears(creditsN),
      city: labelled(card, "Location:") || clean(/Location:\s*(.+)$/i.exec(header)?.[1]),
      pace: labelled(card, "Pace of study:"),
      subjectAreas: subjects ? subjects.split(",").map(clean).filter(Boolean) : [],
      teachingForm: labelled(card, "Teaching form:"),
      periodLabel: labelled(card, "Period:"),
      startDate: labelled(card, "Course starts:"),
      applicationWindow: window.replace(/^Application period\s*/i, ""),
      firstTuitionSek: firstFee ? parseNumber(clean(firstFee.text).replace(/^First tuition fee instalment:?/i, "")) : null,
      totalTuitionSek: totalFee ? parseNumber(clean(totalFee.text).replace(/^Total tuition fee:?/i, "")) : null,
      universityUrl: card.querySelector("a.external")?.getAttribute("href") ?? "",
      portalSelectionId: selectBtn?.getAttribute("data-id") ?? "",
    });
    if (parsed.success) programs.push(parsed.data);
    else skipped.push({ index, reason: parsed.error.issues[0]?.message ?? "invalid" });
  });

  return { programs, skipped, totalCards: cards.length };
}
