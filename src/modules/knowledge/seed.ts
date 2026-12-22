import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
<<<<<<< HEAD
import { KnowledgeEntrySchema, type KnowledgeEntry } from "@/contracts";
=======
import { KnowledgeEntrySchema, type KnowledgeEntry } from "@/contracts/knowledge";
>>>>>>> claude/guides-knowledge-839b5f

/** Loads content/knowledge/*.json. Entries without a verification date stay `draft` and carry the `unverified` tag. */
export function loadKnowledgeSeed(dir: string): KnowledgeEntry[] {
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), "utf8")) as unknown[]).map((r) => KnowledgeEntrySchema.parse(r)));
}
