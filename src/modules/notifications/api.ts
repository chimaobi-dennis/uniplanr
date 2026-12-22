import type { Deadline, InboxItem, NotificationPreferences, NotifyEvent, DeliveryReceipt } from "@/contracts";
export interface NotificationsApi {
  /** Idempotent by event.idempotencyKey. Channels chosen from the plan's entitlements and preferences. */
  notify(event: NotifyEvent): Promise<DeliveryReceipt[]>;
  listInbox(userId: string, opts?: { unreadOnly?: boolean }): Promise<InboxItem[]>;
  unreadCount(userId: string): Promise<number>;
  markRead(userId: string, id: string): Promise<void>;
  markAllRead(userId: string): Promise<void>;
  deleteRead(userId: string): Promise<number>;
  getPreferences(userId: string): Promise<NotificationPreferences>;
  setPreferences(prefs: NotificationPreferences): Promise<void>;
  /** Computes pending reminders from a deadline instant; re-run to reschedule when it changes. */
  scheduleForDeadline(userId: string, ref: { type: string; id: string }, deadline: Deadline): Promise<void>;
  rescheduleOnChange(ref: { type: string; id: string }, deadline: Deadline): Promise<void>;
  handleSmsInbound(from: string, text: string): Promise<void>;
  /** Scheduler hook (Inngest every 15 min): lifecycle scan, due reminders, retries, inbox cleanup. */
  tick?(now: Date): Promise<void>;
}
