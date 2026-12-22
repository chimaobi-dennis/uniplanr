import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import mammoth from "mammoth";
import { splitParagraphs } from "./text";

export interface ExportInput { title: string; body: string }

export async function renderDocx({ title, body }: ExportInput): Promise<Uint8Array> {
  const doc = new Document({
    title,
    sections: [{
      children: [
        new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 }),
        ...splitParagraphs(body).map((p) => new Paragraph({ spacing: { after: 160 }, children: p.split("\n").flatMap((line, i) => [new TextRun({ text: line, break: i ? 1 : 0, font: "Calibri", size: 22 })]) })),
      ],
    }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

/** Characters outside WinAnsi (the PDF standard font encoding) are replaced so export never throws. */
const winAnsiSafe = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...")
  .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]/g, "?");

export async function renderPdf({ title, body }: ExportInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(winAnsiSafe(title));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const size = 11, lead = 16, margin = 64, W = 595, H = 842, maxW = W - margin * 2;
  let page = pdf.addPage([W, H]);
  let y = H - margin;
  const newPage = () => { page = pdf.addPage([W, H]); y = H - margin; };
  const wrap = (text: string, f: typeof font, s: number): string[] => {
    const lines: string[] = [];
    for (const raw of text.split("\n")) {
      let cur = "";
      for (const word of raw.split(/\s+/).filter(Boolean)) {
        const t = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(t, s) > maxW && cur) { lines.push(cur); cur = word; } else cur = t;
      }
      lines.push(cur);
    }
    return lines;
  };
  for (const l of wrap(winAnsiSafe(title), bold, 16)) { page.drawText(l, { x: margin, y, size: 16, font: bold, color: rgb(0, 0, 0) }); y -= 24; }
  y -= 6;
  for (const p of splitParagraphs(body)) {
    for (const l of wrap(winAnsiSafe(p), font, size)) {
      if (y < margin) newPage();
      page.drawText(l, { x: margin, y, size, font, color: rgb(0.1, 0.1, 0.1) });
      y -= lead;
    }
    y -= 8;
  }
  return pdf.save();
}

/** DOCX → text for consistency checks and metadata. Treated as untrusted downstream (see injection.ts). */
export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const r = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return r.value.trim();
}

export type SniffedKind = "pdf" | "docx" | "png" | "jpeg" | "unknown";
export function sniff(bytes: Uint8Array): SniffedKind {
  const b = bytes;
  if (b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  if (b.length > 4 && b[0] === 0x50 && b[1] === 0x4b) return "docx"; // zip container; extraction validates further
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  return "unknown";
}
export const MIME_BY_KIND: Record<string, string> = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", png: "image/png", jpeg: "image/jpeg",
};
