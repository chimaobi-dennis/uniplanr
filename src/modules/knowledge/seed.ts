import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { KnowledgeEntrySchema, type KnowledgeEntry } from "../../contracts/knowledge";

/** Loads content/knowledge/*.json. Entries without a verification date stay `draft` and carry the `unverified` tag. */
export function loadKnowledgeSeed(dir: string): KnowledgeEntry[] {
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), "utf8")) as unknown[]).map((r) => KnowledgeEntrySchema.parse(r)));
}
