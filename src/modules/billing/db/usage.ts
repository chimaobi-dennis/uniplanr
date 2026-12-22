import type { DocumentTarget } from "@/contracts";
import type { DocumentSlotStore, GrantStore, OfferStore, SlotEntry, UsageStore } from "../stores";
import type { PlanKey, UsageRecord } from "../types";
import { isUuid, needUuid, periodKey, type Db } from "./util";

export class PrismaUsage implements UsageStore {
  constructor(private db: Db) {}

  async insert(r: UsageRecord): Promise<boolean> {
    {
      // createMany + skipDuplicates = INSERT .. ON CONFLICT DO NOTHING: no error, no aborted transaction.
      const res = await this.db.usageRecord.createMany({
        skipDuplicates: true,
        data: [{
          userId: needUuid(r.userId, "userId"),
          kind: r.kind === "sms" ? "sms" : "ai_cost",
          quantity: BigInt(r.kind === "sms" ? r.units : r.tokensIn + r.tokensOut),
          costMicros: BigInt(r.costMicroUsd),
          periodKey: periodKey(r.at),
          refType: r.plan, // plan snapshot at the time of the call (cost dashboard per plan)
          refId: r.ref,
          units: r.units,
          provider: r.provider,
          model: r.model,
          feature: r.feature,
          conversationId: isUuid(r.conversationId) ? r.conversationId : null,
          fallbackUsed: r.fallbackUsed,
          errorClass: r.errorClass ?? null,
          createdAt: r.at,
        }],
      });
      return res.count === 1;
    }
  }

  private map(r: Awaited<ReturnType<Db["usageRecord"]["findMany"]>>[number]): UsageRecord {
    return {
      id: r.id, ref: r.refId ?? r.id, userId: r.userId, plan: (r.refType as PlanKey | null) ?? "free", at: r.createdAt,
      kind: r.kind === "sms" ? "sms" : "llm", feature: r.feature ?? "", provider: r.provider ?? "unknown", model: r.model ?? "unknown",
      tokensIn: r.kind === "sms" ? 0 : Number(r.quantity), tokensOut: 0, units: r.units, costMicroUsd: Number(r.costMicros),
      latencyMs: 0, success: r.errorClass === null, fallbackUsed: r.fallbackUsed, errorClass: r.errorClass ?? undefined,
    };
  }

  async list(userId: string, kind: "llm" | "sms", from: Date, to: Date) {
    if (!isUuid(userId)) return [];
    const rows = await this.db.usageRecord.findMany({ where: { userId, kind: kind === "sms" ? "sms" : "ai_cost", createdAt: { gte: from, lt: to } } });
    return rows.map((r) => this.map(r));
  }

  async listAll(from: Date, to: Date) {
    const rows = await this.db.usageRecord.findMany({ where: { kind: { in: ["sms", "ai_cost"] }, createdAt: { gte: from, lt: to } } });
    return rows.map((r) => this.map(r));
  }
}

export class PrismaSlots implements DocumentSlotStore {
  constructor(private db: Db) {}

  private project(userId: string, t: DocumentTarget, docType: string) {
    return this.db.documentProject.findFirst({
      where: {
        userId, deletedAt: null, documentType: { slug: docType },
        ...(t.type === "program_edition" ? { programEditionId: t.id } : { scholarshipEditionId: t.id }),
      },
    });
  }

  async find(userId: string, t: DocumentTarget, docType: string): Promise<SlotEntry | null> {
    if (!isUuid(userId) || !isUuid(t.id)) return null;
    const row = await this.db.documentSlotLedger.findFirst({ where: { userId, targetType: t.type, targetId: t.id, docType, reason: "consume" } });
    if (!row) return null;
    const p = await this.project(userId, t, docType);
    return { id: row.id, userId, targetType: t.type, targetId: t.id, docType, consumedAt: row.consumedAt ?? row.createdAt, revisionsUsed: p?.revisionsUsed ?? 0 };
  }

  async countInWindow(userId: string, from: Date, to: Date | null) {
    if (!isUuid(userId)) return 0;
    return this.db.documentSlotLedger.count({ where: { userId, reason: "consume", consumedAt: { gte: from, ...(to ? { lt: to } : {}) } } });
  }

  /** One transaction per user (advisory lock) so concurrent first drafts cannot overshoot the limit; the unique key makes replays idempotent. */
  async consumeAtomic(entry: Omit<SlotEntry, "revisionsUsed">, window: { from: Date; to: Date | null }, limit: number | null) {
    const userId = needUuid(entry.userId, "userId");
    const targetId = needUuid(entry.targetId, "target id");
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      const win = { gte: window.from, ...(window.to ? { lt: window.to } : {}) };
      const used = await tx.documentSlotLedger.count({ where: { userId, reason: "consume", consumedAt: win } });
      const existing = await tx.documentSlotLedger.findFirst({ where: { userId, targetType: entry.targetType, targetId, docType: entry.docType } });
      if (existing) return { status: "already_consumed" as const, entry: { ...entry, id: existing.id, revisionsUsed: 0 }, used };
      if (limit !== null && used >= limit) return { status: "limit_reached" as const, used };
      const row = await tx.documentSlotLedger.create({
        data: { userId, delta: -1, reason: "consume", targetType: entry.targetType, targetId, docType: entry.docType, consumedAt: entry.consumedAt },
      });
      return { status: "consumed" as const, entry: { ...entry, id: row.id, revisionsUsed: 0 }, used: used + 1 };
    });
  }

  async incrementRevision(userId: string, t: DocumentTarget, docType: string, max: number) {
    if (!isUuid(userId) || !isUuid(t.id)) return "no_slot" as const;
    const p = await this.project(userId, t, docType);
    if (!p) return "no_slot" as const;
    const r = await this.db.documentProject.updateMany({ where: { id: p.id, revisionsUsed: { lt: max } }, data: { revisionsUsed: { increment: 1 }, revisionAllowance: max } });
    if (r.count === 0) return "exhausted" as const;
    return { id: p.id, userId, targetType: t.type, targetId: t.id, docType, consumedAt: p.createdAt, revisionsUsed: p.revisionsUsed + 1 };
  }
}

export class PrismaGrants implements GrantStore {
  constructor(private db: Db) {}
  async addDocuments(userId: string, count: number, expiresAt: Date | null) {
    await this.db.entitlementGrant.create({ data: { userId: needUuid(userId, "userId"), kind: "documents", count, expiresAt, reason: "admin_grant" } });
  }
  async extraDocuments(userId: string, now: Date) {
    if (!isUuid(userId)) return 0;
    const r = await this.db.entitlementGrant.aggregate({ _sum: { count: true }, where: { userId, kind: "documents", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } });
    return r._sum.count ?? 0;
  }
}

/** Once-per-period upgrade offer marker: a unique `setting` key, so concurrent callers see exactly one `true`. */
export class PrismaOffers implements OfferStore {
  constructor(private db: Db) {}
  async markOffered(userId: string, period: string) {
    const r = await this.db.setting.createMany({ skipDuplicates: true, data: [{ key: `billing.offer:${userId}:${period}`, value: { at: new Date().toISOString() } }] });
    return r.count === 1;
  }
}
