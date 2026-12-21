import type { Anomaly, FieldDiff } from "./diff";
import type { MatchEvidence } from "./matching";
import type { ValidationIssue } from "./validation";
import type { Edition, ExtractedFacts, IngestionEvent, Program } from "./types";

export type ReviewKind = "new" | "match_ambiguous" | "diff" | "discontinued" | "link_unmatched" | "stale" | "step_override";
export type ReviewStatus = "pending" | "accepted" | "edited" | "rejected";

export interface ReviewItem {
  id: string;
  kind: ReviewKind;
  programId: string | null;
  editionId: string | null;
  /** Proposed fact values keyed by field; applied to the draft edition on accept. */
  proposed: Partial<ExtractedFacts>;
  diffs: FieldDiff[];
  anomalies: Anomaly[];
  issues: ValidationIssue[];
  evidence: MatchEvidence[];
  summary: string;
  status: ReviewStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  rejectReason: string | null;
  createdAt: string;
}

export interface IngestionRepository {
  getProgram(id: string): Promise<Program | null>;
  listPrograms(): Promise<Program[]>;
  savePrograms(p: Program): Promise<void>;
  getEdition(id: string): Promise<Edition | null>;
  listEditions(filter?: { programId?: string; reviewStatus?: Edition["reviewStatus"] }): Promise<Edition[]>;
  saveEdition(e: Edition): Promise<void>;
  getItem(id: string): Promise<ReviewItem | null>;
  listItems(filter?: { status?: ReviewStatus; editionId?: string; kind?: ReviewKind }): Promise<ReviewItem[]>;
  saveItem(i: ReviewItem): Promise<void>;
  emit(e: IngestionEvent): Promise<void>;
}

export class InMemoryIngestionRepository implements IngestionRepository {
  programs = new Map<string, Program>();
  editions = new Map<string, Edition>();
  items = new Map<string, ReviewItem>();
  events: IngestionEvent[] = [];
  async getProgram(id: string) { return this.programs.get(id) ?? null; }
  async listPrograms() { return [...this.programs.values()]; }
  async savePrograms(p: Program) { this.programs.set(p.id, structuredClone(p)); }
  async getEdition(id: string) { const e = this.editions.get(id); return e ? structuredClone(e) : null; }
  async listEditions(f: { programId?: string; reviewStatus?: Edition["reviewStatus"] } = {}) {
    return [...this.editions.values()].filter((e) => (!f.programId || e.programId === f.programId) && (!f.reviewStatus || e.reviewStatus === f.reviewStatus)).map((e) => structuredClone(e));
  }
  async saveEdition(e: Edition) { this.editions.set(e.id, structuredClone(e)); }
  async getItem(id: string) { const i = this.items.get(id); return i ? structuredClone(i) : null; }
  async listItems(f: { status?: ReviewStatus; editionId?: string; kind?: ReviewKind } = {}) {
    return [...this.items.values()].filter((i) => (!f.status || i.status === f.status) && (!f.editionId || i.editionId === f.editionId) && (!f.kind || i.kind === f.kind)).map((i) => structuredClone(i));
  }
  async saveItem(i: ReviewItem) { this.items.set(i.id, structuredClone(i)); }
  async emit(e: IngestionEvent) { this.events.push(e); }
}
