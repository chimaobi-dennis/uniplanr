import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { findStale, importLegacyKnowledge, isStale, KnowledgeStore, loadKnowledgeSeed } from "./index";
<<<<<<< HEAD
import type { KnowledgeEntry } from "@/contracts";
=======
import type { KnowledgeEntry } from "@/contracts/knowledge";
>>>>>>> claude/guides-knowledge-839b5f

const seed = loadKnowledgeSeed(join(process.cwd(), "content/knowledge"));
const pub = (o: Partial<KnowledgeEntry> & { id: string; title: string; body: string }): KnowledgeEntry => ({
  tags: [], appliesTo: { countries: [], tracks: [], audiences: [] }, reverifyAfterDays: 180, status: "published", version: 1,
  sourceUrl: "https://example.org/x", lastVerified: "2026-12-01T00:00:00Z", ...o,
});

describe("knowledge seed", () => {
  it("every entry has a source URL and is draft + unverified (nothing is claimed as verified)", () => {
    expect(seed.length).toBeGreaterThan(8);
    for (const e of seed) { expect(e.sourceUrl, e.id).toBeTruthy(); expect(e.status).toBe("draft"); expect(e.tags).toContain("unverified"); }
  });
  it("chat search returns nothing from unpublished entries; admin preview finds them", async () => {
    const s = new KnowledgeStore();
    for (const e of seed) await s.put(e);
    expect(await s.searchKnowledge("residence permit")).toEqual([]);
    const hits = await s.searchKnowledge("residence permit for studies", { includeUnpublished: true });
    expect(hits[0].entryId).toBe("kb-residence-permit");
  });
});

describe("search and staleness", () => {
  it("ranks by BM25 with title boost and filters by track", async () => {
    const s = new KnowledgeStore();
    await s.put(pub({ id: "a", title: "Residence permit steps", body: "Apply with the migration agency.", appliesTo: { countries: ["SE"], tracks: ["visa"], audiences: [] } }));
    await s.put(pub({ id: "b", title: "Housing", body: "A permit is not needed for housing, ask the housing service.", appliesTo: { countries: ["SE"], tracks: ["pre-arrival"], audiences: [] } }));
    const hits = await s.searchKnowledge("permit", { now: "2026-12-22T00:00:00Z" });
    expect(hits.map((h) => h.entryId)).toEqual(["a", "b"]);
    expect((await s.searchKnowledge("permit", { tracks: ["pre-arrival"] })).map((h) => h.entryId)).toEqual(["b"]);
    expect(hits[0]).toMatchObject({ sourceUrl: "https://example.org/x", stale: false });
  });
  it("flags stale hits so the answer says verify on the official page", async () => {
    const s = new KnowledgeStore();
    await s.put(pub({ id: "old", title: "Fees", body: "fee info", lastVerified: "2025-01-01T00:00:00Z" }));
    expect((await s.searchKnowledge("fees", { now: "2026-12-22T00:00:00Z" }))[0].stale).toBe(true);
  });
  it("findStale lists expired, never-verified and unsourced entries, oldest first", () => {
    const now = "2026-12-22T00:00:00Z";
    const entries = [pub({ id: "ok", title: "t", body: "b" }), pub({ id: "exp", title: "t", body: "b", lastVerified: "2025-06-01T00:00:00Z" }),
      { ...pub({ id: "nov", title: "t", body: "b" }), status: "draft" as const, lastVerified: undefined }, { ...pub({ id: "nos", title: "t", body: "b" }), status: "draft" as const, sourceUrl: undefined }];
    const r = findStale(entries, now);
    expect(r.map((x) => [x.entry.id, x.reason])).toEqual(expect.arrayContaining([["exp", "expired"], ["nov", "never_verified"], ["nos", "no_source"]]));
    expect(r.find((x) => x.entry.id === "ok")).toBeUndefined();
    expect(isStale(entries[0], now)).toBe(false);
  });
  it("the contract refuses to publish an entry without source or verification", async () => {
    const s = new KnowledgeStore();
    await expect(s.put(pub({ id: "bad", title: "t", body: "b", sourceUrl: undefined }))).rejects.toThrow();
  });
});

describe("legacy import", () => {
  it("maps rows to draft entries, skips inactive and unverifiable marketing claims", () => {
    const r = importLegacyKnowledge([
      { id: 1, category: "pricing", topic: "Premium", question: "What does Premium cost?", answer: "Premium covers advisor support.", keywords: "premium, advisor", priority: 2, is_active: true },
      { id: 2, category: "platform", topic: "Old", question: "q", answer: "a", is_active: 0 },
      { id: 3, category: "platform", topic: "Claim", question: "q", answer: "We have a 98% success rate", is_active: 1 },
    ]);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ id: "legacy-1", status: "draft", title: "Premium" });
    expect(r.entries[0].tags).toEqual(expect.arrayContaining(["pricing", "premium", "unverified"]));
    expect(r.skipped.map((s) => s.id)).toEqual([2, 3]);
  });
});
