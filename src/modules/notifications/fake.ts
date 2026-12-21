import type { DeliveryReceipt, InboxItem, NotificationPreferences } from "@/contracts";
import type { NotificationsApi } from "./api";

export function createNotificationsFake(): NotificationsApi & { sent: DeliveryReceipt[] } {
  const inbox: InboxItem[] = [];
  const sent: DeliveryReceipt[] = [];
  const prefs = new Map<string, NotificationPreferences>();
  const seen = new Set<string>();
  return {
    sent,
    async notify(e) {
      if (seen.has(e.idempotencyKey)) return [];
      seen.add(e.idempotencyKey);
      const at = new Date().toISOString();
      inbox.push({ id: `n${inbox.length + 1}`, userId: e.userId, type: "system", priority: "normal", title: e.key, body: JSON.stringify(e.vars), createdAt: at });
      const r: DeliveryReceipt = { id: `d${sent.length + 1}`, userId: e.userId, channel: "in_app", eventKey: e.key, idempotencyKey: e.idempotencyKey, status: "delivered", costMicroUsd: 0, at };
      sent.push(r);
      return [r];
    },
    async listInbox(u, o) { return inbox.filter((i) => i.userId === u && (!o?.unreadOnly || !i.readAt)); },
    async unreadCount(u) { return inbox.filter((i) => i.userId === u && !i.readAt).length; },
    async markRead(_u, id) { const i = inbox.find((x) => x.id === id); if (i) i.readAt = new Date().toISOString(); },
    async markAllRead(u) { inbox.filter((i) => i.userId === u).forEach((i) => (i.readAt ??= new Date().toISOString())); },
    async deleteRead(u) { const n = inbox.length; for (let k = inbox.length - 1; k >= 0; k--) if (inbox[k].userId === u && inbox[k].readAt) inbox.splice(k, 1); return n - inbox.length; },
    async getPreferences(u) { return prefs.get(u) ?? { userId: u, email: true, inApp: true, sms: { optedIn: false }, quietHours: { start: "21:00", end: "08:00" } }; },
    async setPreferences(p) { prefs.set(p.userId, p); },
    async scheduleForDeadline() {},
    async rescheduleOnChange() {},
    async handleSmsInbound() {},
  };
}
