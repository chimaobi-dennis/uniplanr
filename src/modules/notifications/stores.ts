import { DAY_MS, INBOX_RETENTION_DAYS } from "./config";
import type { NotificationPreferences } from "@/contracts";
import type { Delivery, DeliveryStatus, InboxRecord, InboxType, PhoneNumber, Reminder } from "./types";

let seq = 0;
export const nextId = (p: string) => `${p}_${++seq}`;

export interface ReminderStore {
  /** Idempotent insert keyed by (userId, ruleKey, periodKey). Returns null when it already exists. */
  insertIfAbsent(r: Omit<Reminder, "id" | "status">): Promise<Reminder | null>;
  due(now: Date): Promise<Reminder[]>;
  get(id: string): Promise<Reminder | undefined>;
  list(filter?: { userId?: string; subjectId?: string; status?: Reminder["status"] }): Promise<Reminder[]>;
  update(id: string, patch: Partial<Reminder>): Promise<void>;
}

export class InMemoryReminderStore implements ReminderStore {
  private rows = new Map<string, Reminder>();
  private keys = new Set<string>();
  private k = (userId: string, ruleKey: string, periodKey: string) => `${userId}|${ruleKey}|${periodKey}`;

  async insertIfAbsent(r: Omit<Reminder, "id" | "status">): Promise<Reminder | null> {
    const key = this.k(r.userId, r.ruleKey, r.periodKey);
    if (this.keys.has(key)) return null;
    this.keys.add(key);
    const row: Reminder = { ...r, id: nextId("rem"), status: "pending" };
    this.rows.set(row.id, row);
    return row;
  }
  async due(now: Date) {
    return [...this.rows.values()].filter((r) => r.status === "pending" && r.scheduledAt <= now).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  async get(id: string) {
    return this.rows.get(id);
  }
  async list(f: { userId?: string; subjectId?: string; status?: Reminder["status"] } = {}) {
    return [...this.rows.values()].filter((r) => (!f.userId || r.userId === f.userId) && (!f.subjectId || r.subjectId === f.subjectId) && (!f.status || r.status === f.status));
  }
  async update(id: string, patch: Partial<Reminder>) {
    const r = this.rows.get(id);
    if (r) Object.assign(r, patch);
  }
}

export interface DeliveryStore {
  insert(d: Omit<Delivery, "id" | "createdAt" | "updatedAt">, now: Date): Promise<Delivery>;
  get(id: string): Promise<Delivery | undefined>;
  update(id: string, patch: Partial<Delivery>, now: Date): Promise<void>;
  findByProviderId(provider: string, providerMessageId: string): Promise<Delivery | undefined>;
  list(filter?: DeliveryFilter): Promise<Delivery[]>;
  retryDue(now: Date): Promise<Delivery[]>;
}
export interface DeliveryFilter {
  userId?: string;
  channel?: Delivery["channel"];
  status?: DeliveryStatus;
  reminderId?: string;
  since?: Date;
}

export class InMemoryDeliveryStore implements DeliveryStore {
  private rows = new Map<string, Delivery>();
  async insert(d: Omit<Delivery, "id" | "createdAt" | "updatedAt">, now: Date) {
    const row: Delivery = { ...d, id: nextId("dlv"), createdAt: now, updatedAt: now };
    this.rows.set(row.id, row);
    return row;
  }
  async get(id: string) {
    return this.rows.get(id);
  }
  async update(id: string, patch: Partial<Delivery>, now: Date) {
    const r = this.rows.get(id);
    if (r) Object.assign(r, patch, { updatedAt: now });
  }
  async findByProviderId(provider: string, providerMessageId: string) {
    return [...this.rows.values()].find((r) => r.provider === provider && r.providerMessageId === providerMessageId);
  }
  async list(f: DeliveryFilter = {}) {
    return [...this.rows.values()].filter((r) => (!f.userId || r.userId === f.userId) && (!f.channel || r.channel === f.channel) && (!f.status || r.status === f.status) && (!f.reminderId || r.reminderId === f.reminderId) && (!f.since || r.updatedAt >= f.since || r.createdAt >= f.since));
  }
  async retryDue(now: Date) {
    return [...this.rows.values()].filter((r) => r.status === "queued" && r.nextAttemptAt && r.nextAttemptAt <= now);
  }
}

export interface PhoneStore {
  get(userId: string): Promise<PhoneNumber | undefined>;
  findByE164(e164: string): Promise<PhoneNumber[]>;
  upsert(p: PhoneNumber): Promise<void>;
}
export class InMemoryPhoneStore implements PhoneStore {
  private rows = new Map<string, PhoneNumber>();
  async get(userId: string) {
    return this.rows.get(userId);
  }
  async findByE164(e164: string) {
    return [...this.rows.values()].filter((p) => p.e164 === e164);
  }
  async upsert(p: PhoneNumber) {
    this.rows.set(p.userId, { ...p });
  }
}

export interface InboxFilter {
  type?: InboxType;
  unreadOnly?: boolean;
  limit?: number;
}

export interface InboxStats {
  total: number;
  unread: number;
  byType: Record<string, { total: number; unread: number }>;
}

/** In-app inbox (legacy NotificationService parity, LEGACY_PARITY S15). */
export interface InboxStore {
  create(item: Omit<InboxRecord, "id" | "createdAt" | "readAt">, now: Date): Promise<InboxRecord>;
  list(userId: string, f?: InboxFilter): Promise<InboxRecord[]>;
  unreadCount(userId: string): Promise<number>;
  stats(userId: string): Promise<InboxStats>;
  markRead(userId: string, id: string, now: Date): Promise<boolean>;
  markUnread(userId: string, id: string): Promise<boolean>;
  markAllRead(userId: string, now: Date): Promise<number>;
  delete(userId: string, id: string): Promise<boolean>;
  deleteRead(userId: string): Promise<number>;
  /** Removes READ items older than the retention window (legacy: read_at < now-30d). */
  cleanup(now: Date): Promise<number>;
}

export class InMemoryInbox implements InboxStore {
  private rows = new Map<string, InboxRecord>();
  constructor(private retentionDays = INBOX_RETENTION_DAYS) {}

  async create(item: Omit<InboxRecord, "id" | "createdAt" | "readAt">, now: Date): Promise<InboxRecord> {
    if (item.dedupeKey) {
      const dup = [...this.rows.values()].find((r) => r.userId === item.userId && r.dedupeKey === item.dedupeKey);
      if (dup) return dup;
    }
    const row: InboxRecord = { ...item, id: nextId("ntf"), createdAt: now };
    this.rows.set(row.id, row);
    return row;
  }
  async list(userId: string, f: InboxFilter = {}): Promise<InboxRecord[]> {
    const out = [...this.rows.values()]
      .filter((r) => r.userId === userId && (!f.type || r.type === f.type) && (!f.unreadOnly || !r.readAt))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return f.limit ? out.slice(0, f.limit) : out;
  }
  async unreadCount(userId: string): Promise<number> {
    return (await this.list(userId, { unreadOnly: true })).length;
  }
  async stats(userId: string) {
    const all = await this.list(userId);
    const byType: Record<string, { total: number; unread: number }> = {};
    for (const r of all) {
      const s = (byType[r.type] ??= { total: 0, unread: 0 });
      s.total++;
      if (!r.readAt) s.unread++;
    }
    return { total: all.length, unread: all.filter((r) => !r.readAt).length, byType };
  }
  private own(userId: string, id: string) {
    const r = this.rows.get(id);
    return r && r.userId === userId ? r : undefined;
  }
  async markRead(userId: string, id: string, now: Date) {
    const r = this.own(userId, id);
    if (r && !r.readAt) r.readAt = now;
    return !!r;
  }
  async markUnread(userId: string, id: string) {
    const r = this.own(userId, id);
    if (r) r.readAt = undefined;
    return !!r;
  }
  async markAllRead(userId: string, now: Date) {
    let n = 0;
    for (const r of this.rows.values()) if (r.userId === userId && !r.readAt) {
        r.readAt = now;
        n++;
      }
    return n;
  }
  async delete(userId: string, id: string) {
    return this.own(userId, id) ? this.rows.delete(id) : false;
  }
  async deleteRead(userId: string) {
    let n = 0;
    for (const [id, r] of this.rows) if (r.userId === userId && r.readAt) {
        this.rows.delete(id);
        n++;
      }
    return n;
  }
  /** Removes READ items older than the retention window (legacy: read_at < now-30d). */
  async cleanup(now: Date): Promise<number> {
    const cutoff = now.getTime() - this.retentionDays * DAY_MS;
    let n = 0;
    for (const [id, r] of this.rows) if (r.readAt && r.readAt.getTime() < cutoff) {
        this.rows.delete(id);
        n++;
      }
    return n;
  }
}

export interface PrefsStore {
  get(userId: string): Promise<NotificationPreferences | undefined>;
  set(p: NotificationPreferences): Promise<void>;
}
export class InMemoryPrefsStore implements PrefsStore {
  private m = new Map<string, NotificationPreferences>();
  async get(u: string) {
    return this.m.get(u);
  }
  async set(p: NotificationPreferences) {
    this.m.set(p.userId, p);
  }
}
