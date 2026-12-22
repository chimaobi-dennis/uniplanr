<<<<<<< HEAD
import type { KnowledgeEntry } from "@/contracts";
=======
import type { KnowledgeEntry } from "@/contracts/knowledge";
>>>>>>> claude/guides-knowledge-839b5f

/** Row shape of legacy `chatbot_knowledge_base`. */
export interface LegacyChatbotKnowledge {
  id: number;
  category: string;
  topic: string;
  question: string;
  answer: string;
  keywords?: string | null;
  priority?: number;
  is_active?: boolean | number;
}

/** Marketing claims from the legacy bot that must not be carried (LEGACY_PARITY: do not port). */
const FORBIDDEN = [/\b\d{2,3}\s?%\s+success/i, /\bguarantee/i, /\b\d{3,}\+\s+students/i, /non-refundable application fee/i];

export interface ImportResult { entries: KnowledgeEntry[]; skipped: { id: number; reason: string }[] }

/**
 * Maps legacy rows to DRAFT entries. They have no source URL, so they can never be published
 * (contract refine) until an editor adds a source and verification date.
 */
export function importLegacyKnowledge(rows: LegacyChatbotKnowledge[], opts: { idPrefix?: string } = {}): ImportResult {
  const entries: KnowledgeEntry[] = [];
  const skipped: { id: number; reason: string }[] = [];
  for (const r of rows) {
    if (r.is_active === false || r.is_active === 0) { skipped.push({ id: r.id, reason: "inactive" }); continue; }
    const text = `${r.question} ${r.answer}`;
    if (FORBIDDEN.some((re) => re.test(text))) { skipped.push({ id: r.id, reason: "unverifiable marketing claim" }); continue; }
    const tags = [...new Set([r.category, ...(r.keywords ?? "").split(",")].map((s) => s.trim().toLowerCase()).filter(Boolean)), "unverified", "legacy-import"];
    entries.push({
      id: `${opts.idPrefix ?? "legacy"}-${r.id}`,
      title: r.topic || r.question,
      body: `${r.question}\n\n${r.answer}`,
      tags,
      appliesTo: { countries: [], tracks: [], audiences: [] },
      reverifyAfterDays: 180,
      status: "draft",
      version: 1,
    });
  }
  return { entries, skipped };
}
