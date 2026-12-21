import { DAY_MS, INBOX_RETENTION_DAYS } from "./config";
import type { Delivery, DeliveryStatus, InboxRecord, InboxType, PhoneNumber, Reminder } from "./types";

let seq = 0;
export const nextId = (p: string) => `${p}_${++seq}`;

export interface ReminderStore {
  /** Idempotent insert keyed by (userId, ruleKey, periodKey). Returns null when it already exists. */
  insertIfAbsent(r: Omit<Reminder, "id" | "status">): Reminder | null;
  due(now: Date): Reminder[];
  get(id: string): Reminder | undefined;
  list(filter?: { userId?: string; subjectId?: string; status?: Reminder["status"] }): Reminder[];
  update(id: string, patch: Partial<Reminder>): void;
}

export class InMemoryReminderStore implements ReminderStore {
  private rows = new Map<string, Reminder>();
  private keys = new Set<string>();
  private k = (userId: string, ruleKey: string, periodKey: string) => `${userId}|${ruleKey}|${periodKey}`;

  insertIfAbsent(r: Omit<Reminder, "id" | "status">): Reminder | null {
    const key = this.k(r.userId, r.ruleKey, r.periodKey);
    if (this.keys.has(key)) return null;
    this.keys.add(key);
    const row: Reminder = { ...r, id: nextId("rem"), status: "pending" };
    this.rows.set(row.id, row);
    return row;
  }
  due(now: Date) {
    return [...this.rows.values()].filter((r) => r.status === "pending" && r.scheduledAt <= now).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  get(id: string) {
    return this.rows.get(id);
  }
  list(f: { userId?: string; subjectId?: string; status?: Reminder["status"] } = {}) {
    return [...this.rows.values()].filter((r) => (!f.userId || r.userId === f.userId) && (!f.subjectId || r.subjectId === f.subjectId) && (!f.status || r.status === f.status));
  }
  update(id: string, patch: Partial<Reminder>) {
    const r = this.rows.get(id);
    if (r) Object.assign(r, patch);
  }
}

export interface DeliveryStore {
  insert(d: Omit<Delivery, "id" | "createdAt" | "updatedAt">, now: Date): Delivery;
  get(id: string): Delivery | undefined;
  update(id: string, patch: Partial<Delivery>, now: Date): void;
  findByProviderId(provider: string, providerMessageId: string): Delivery | undefined;
  list(filter?: { userId?: string; channel?: Delivery["channel"]; status?: DeliveryStatus; reminderId?: string }): Delivery[];
  retryDue(now: Date): Delivery[];
}

export class InMemoryDeliveryStore implements DeliveryStore {
  private rows = new Map<string, Delivery>();
  insert(d: Omit<Delivery, "id" | "createdAt" | "updatedAt">, now: Date) {
    const row: Delivery = { ...d, id: nextId("dlv"), createdAt: now, updatedAt: now };
    this.rows.set(row.id, row);
    return row;
  }
  get(id: string) {
    return this.rows.get(id);
  }
  update(id: string, patch: Partial<Delivery>, now: Date) {
    const r = this.rows.get(id);
    if (r) Object.assign(r, patch, { updatedAt: now });
  }
  findByProviderId(provider: string, providerMessageId: string) {
    return [...this.rows.values()].find((r) => r.provider === provider && r.providerMessageId === providerMessageId);
  }
  list(f: { userId?: string; channel?: Delivery["channel"]; status?: DeliveryStatus; reminderId?: string } = {}) {
    return [...this.rows.values()].filter((r) => (!f.userId || r.userId === f.userId) && (!f.channel || r.channel === f.channel) && (!f.status || r.status === f.status) && (!f.reminderId || r.reminderId === f.reminderId));
  }
  retryDue(now: Date) {
    return [...this.rows.values()].filter((r) => r.status === "queued" && r.nextAttemptAt && r.nextAttemptAt <= now);
  }
}

export interface PhoneStore {
  get(userId: string): PhoneNumber | undefined;
  findByE164(e164: string): PhoneNumber[];
  upsert(p: PhoneNumber): void;
}
export class InMemoryPhoneStore implements PhoneStore {
  private rows = new Map<string, PhoneNumber>();
  get(userId: string) {
    return this.rows.get(userId);
  }
  findByE164(e164: string) {
    return [...this.rows.values()].filter((p) => p.e164 === e164);
  }
  upsert(p: PhoneNumber) {
    this.rows.set(p.userId, { ...p });
  }
}

export interface InboxFilter {
  type?: InboxType;
  unreadOnly?: boolean;
  limit?: number;
}

/** In-app inbox (legacy NotificationService parity, LEGACY_PARITY S15). */
export class InMemoryInbox {
  private rows = new Map<string, InboxRecord>();
  constructor(private retentionDays = INBOX_RETENTION_DAYS) {}

  create(item: Omit<InboxRecord, "id" | "createdAt" | "readAt">, now: Date): InboxRecord {
    if (item.dedupeKey) {
      const dup = [...this.rows.values()].find((r) => r.userId === item.userId && r.dedupeKey === item.dedupeKey);
      if (dup) return dup;
    }
    const row: InboxRecord = { ...item, id: nextId("ntf"), createdAt: now };
    this.rows.set(row.id, row);
    return row;
  }
  list(userId: string, f: InboxFilter = {}): InboxRecord[] {
    const out = [...this.rows.values()]
      .filter((r) => r.userId === userId && (!f.type || r.type === f.type) && (!f.unreadOnly || !r.readAt))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return f.limit ? out.slice(0, f.limit) : out;
  }
  unreadCount(userId: string) {
    return this.list(userId, { unreadOnly: true }).length;
  }
  stats(userId: string) {
    const all = this.list(userId);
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
  markRead(userId: string, id: string, now: Date) {
    const r = this.own(userId, id);
    if (r && !r.readAt) r.readAt = now;
    return !!r;
  }
  markUnread(userId: string, id: string) {
    const r = this.own(userId, id);
    if (r) r.readAt = undefined;
    return !!r;
  }
  markAllRead(userId: string, now: Date) {
    let n = 0;
    for (const r of this.rows.values()) if (r.userId === userId && !r.readAt) {
        r.readAt = now;
        n++;
      }
    return n;
  }
  delete(userId: string, id: string) {
    return this.own(userId, id) ? this.rows.delete(id) : false;
  }
  deleteRead(userId: string) {
    let n = 0;
    for (const [id, r] of this.rows) if (r.userId === userId && r.readAt) {
        this.rows.delete(id);
        n++;
      }
    return n;
  }
  /** Removes READ items older than the retention window (legacy: read_at < now-30d). */
  cleanup(now: Date): number {
    const cutoff = now.getTime() - this.retentionDays * DAY_MS;
    let n = 0;
    for (const [id, r] of this.rows) if (r.readAt && r.readAt.getTime() < cutoff) {
        this.rows.delete(id);
        n++;
      }
    return n;
  }
}
