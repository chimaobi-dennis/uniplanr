import { z } from "zod";
import { IdSchema, InstantSchema } from "./common";

export const KnowledgeStatusSchema = z.enum(["draft", "in_review", "published", "archived"]);

/** Sweden admissions knowledge entry. Chat only cites `published` entries with a source and verified date (A9). */
export const KnowledgeEntrySchema = z.object({
  id: IdSchema,
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()).default([]),
  appliesTo: z.object({
    countries: z.array(z.string()).default([]),
    tracks: z.array(z.string()).default([]),
    audiences: z.array(z.string()).default([]),
  }).default({ countries: [], tracks: [], audiences: [] }),
  sourceUrl: z.string().url().optional(),
  lastVerified: InstantSchema.optional(),
  /** Entry is stale after this many days unverified. */
  reverifyAfterDays: z.number().int().positive().default(180),
  owner: IdSchema.optional(),
  status: KnowledgeStatusSchema,
  version: z.number().int().positive(),
}).refine((e) => e.status !== "published" || (!!e.sourceUrl && !!e.lastVerified), {
  message: "Published entries need sourceUrl and lastVerified",
});
export type KnowledgeEntry = z.infer<typeof KnowledgeEntrySchema>;

export const KnowledgeSearchHitSchema = z.object({
  entryId: IdSchema,
  title: z.string(),
  snippet: z.string(),
  score: z.number(),
  sourceUrl: z.string().url(),
  lastVerified: InstantSchema,
  /** When true, the answer must say "verify on the official page". */
  stale: z.boolean(),
});
export type KnowledgeSearchHit = z.infer<typeof KnowledgeSearchHitSchema>;
