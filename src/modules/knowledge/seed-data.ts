import entries from "@/../content/knowledge/sweden-process.json";
import { KnowledgeEntrySchema, type KnowledgeEntry } from "@/contracts/knowledge";

/** Bundled seed (JSON import, no fs at runtime). All entries are drafts until an owner verifies and publishes them. */
export const bundledKnowledge = (): KnowledgeEntry[] => (entries as unknown[]).map((e) => KnowledgeEntrySchema.parse(e));
