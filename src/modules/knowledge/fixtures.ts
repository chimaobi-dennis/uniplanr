import type { KnowledgeEntry } from "@/contracts";
export const fixtureKnowledge: KnowledgeEntry[] = [
  { id: "kb_portal_limit", title: "How many programmes can I choose?", body: "The central portal lets international applicants add up to 4 programmes per round.", tags: ["portal", "admission"], appliesTo: { countries: [], tracks: ["admission"], audiences: [] }, sourceUrl: "https://example.test/portal-faq", lastVerified: "2026-11-01T00:00:00Z", reverifyAfterDays: 180, status: "published", version: 1 },
  { id: "kb_old_fee", title: "Application fee amount", body: "Synthetic stale entry for tests.", tags: ["fees"], appliesTo: { countries: [], tracks: [], audiences: [] }, sourceUrl: "https://example.test/fees", lastVerified: "2025-01-01T00:00:00Z", reverifyAfterDays: 180, status: "published", version: 1 },
];
