import type { EmailAdapter, Receipt, SmsRouter } from "./adapters";
import { smsSegments } from "./adapters";
import { planChannels } from "./channels";
import { DAY_MS, DEFAULT_ALERTS, DEFAULT_LIFECYCLE_EXTRA, DEFAULT_LIMITS, HOUR_MS, RETRY, defaultRules, type AlertThresholds, type DeliveryLimits, type LifecycleExtra, type OffsetRuleConfig } from "./config";
import { liveVars, lifecycleCandidates, subjectCandidates, type Candidate } from "./rules";
import { InMemoryDeliveryStore, InMemoryInbox, InMemoryPhoneStore, InMemoryReminderStore, type DeliveryStore, type InboxStore, type PhoneStore, type ReminderStore } from "./stores";
import { EMAIL_FOOTER, copyViolations, render, type TemplateDef } from "./templates";
import type { ChannelEntitlements, Delivery, DeliveryStatus, NotifyRequest, PhoneNumber, Reminder, ReminderSubject, UserActivityContext, UserContact } from "./types";

// ---- ports (implemented by neighbours; fakes in index.ts) ----
export interface EntitlementsPort {
  /** billing.getEntitlements(userId).channels */
  getChannels(userId: string): Promise<ChannelEntitlements>;
}
export interface UserDirectoryPort {
  getContact(userId: string): Promise<UserContact | undefined>;
}
export interface UsagePort {
  /** billing.recordUsage; idempotent by ref */
  recordSmsUsage(a: { userId: string; ref: string; costMicroUsd: number; country: string }): Promise<void>;
}
/** Optional notify.personalize (WS-N). Output is validated and falls back to the static template. */
export interface PersonalizerPort {
  personalize(a: { templateKey: string; locale: string; facts: Record<string, string | number> }): Promise<{ subject?: string; body: string } | undefined>;
}

export interface Alert {
  kind: "hourly_limit" | "daily_limit" | "failure_rate";
  value: number;
  message: string;
}

export interface ServiceDeps {
  reminders?: ReminderStore;
  deliveries?: DeliveryStore;
  phones?: PhoneStore;
  inbox?: InboxStore;
  email: EmailAdapter;
  sms: SmsRouter;
  entitlements: EntitlementsPort;
  directory: UserDirectoryPort;
  usage: UsagePort;
  rules?: Record<string, OffsetRuleConfig>;
  extra?: LifecycleExtra;
  limits?: DeliveryLimits;
  alerts?: AlertThresholds;
  unsubscribeUrl?: (userId: string) => string;
  personalizer?: PersonalizerPort;
  /** Optional dynamic config (DB-backed): reloaded at most once a minute. */
  loadRules?: () => Promise<Record<string, OffsetRuleConfig>>;
  loadTemplates?: () => Promise<Partial<Record<string, TemplateDef>>>;
  loadSettings?: () => Promise<{ limits: DeliveryLimits; alerts: AlertThresholds }>;
}

const RANK: Record<DeliveryStatus, number> = { queued: 0, sent: 1, delivered: 2, opened: 3, clicked: 4, bounced: 9, failed: 9 };
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const START_WORDS = new Set(["START", "YES", "UNSTOP"]);

export class NotificationService {
  readonly reminders: ReminderStore;
  readonly deliveries: DeliveryStore;
  readonly phones: PhoneStore;
  readonly inbox: InboxStore;
  private rules: Record<string, OffsetRuleConfig>;
  private extra: LifecycleExtra;
  private limits: DeliveryLimits;
  private alertCfg: AlertThresholds;
  private suppressedEmail = new Set<string>();
  private templateOverrides: Partial<Record<string, TemplateDef>> | undefined;
  private loadedAt = 0;

  /** Reload admin-managed rules, templates and limits (cached 60 s). Failures keep the last good config. */
  private async refresh(now: Date) {
    if (!this.d.loadRules && !this.d.loadTemplates && !this.d.loadSettings) return;
    if (now.getTime() - this.loadedAt < 60_000 && this.loadedAt !== 0) return;
    this.loadedAt = now.getTime();
    try {
      if (this.d.loadRules) this.rules = await this.d.loadRules();
      if (this.d.loadTemplates) this.templateOverrides = await this.d.loadTemplates();
      if (this.d.loadSettings) {
        const s = await this.d.loadSettings();
        this.limits = s.limits;
        this.alertCfg = s.alerts;
      }
    } catch {
      /* keep previous config */
    }
  }

  constructor(private d: ServiceDeps) {
    this.reminders = d.reminders ?? new InMemoryReminderStore();
    this.deliveries = d.deliveries ?? new InMemoryDeliveryStore();
    this.phones = d.phones ?? new InMemoryPhoneStore();
    this.inbox = d.inbox ?? new InMemoryInbox();
    this.rules = d.rules ?? defaultRules();
    this.extra = d.extra ?? DEFAULT_LIFECYCLE_EXTRA;
    this.limits = d.limits ?? DEFAULT_LIMITS;
    this.alertCfg = d.alerts ?? DEFAULT_ALERTS;
  }

  // ---------- scheduling ----------
  private async insert(cands: Candidate[]): Promise<Reminder[]> {
    const out: Reminder[] = [];
    for (const c of cands) {
      const r = await this.reminders.insertIfAbsent(c);
      if (r) out.push(r);
    }
    return out;
  }

  /** Schedule reminders for a deadline/event. A changed date cancels stale pending reminders and plans new ones. */
  async scheduleSubject(s: ReminderSubject, now: Date): Promise<{ created: number; cancelled: number }> {
    await this.refresh(now);
    const prefix = `${s.id}:${s.at.getTime()}:`;
    let cancelled = 0;
    for (const r of await this.reminders.list({ userId: s.userId, subjectId: s.id, status: "pending" })) {
      if (s.done || !r.periodKey.startsWith(prefix)) {
        await this.reminders.update(r.id, { status: "cancelled" });
        cancelled++;
      }
    }
    return { created: (await this.insert(subjectCandidates(s, this.rules, now))).length, cancelled };
  }

  async cancelSubject(userId: string, subjectId: string): Promise<number> {
    const pend = await this.reminders.list({ userId, subjectId, status: "pending" });
    await Promise.all(pend.map((r) => this.reminders.update(r.id, { status: "cancelled" })));
    return pend.length;
  }

  /** Called on guides.diffDeadlines output (program.changed): reschedule and tell the student. */
  async onDeadlineChanged(s: ReminderSubject, oldAt: Date | null, now: Date) {
    const res = await this.scheduleSubject(s, now);
    if (oldAt && oldAt.getTime() !== s.at.getTime() && !s.done) {
      await this.notify(
        {
          userId: s.userId,
          templateKey: "deadline_changed",
          category: "reminder",
          vars: { title: s.title, dueLocal: new Intl.DateTimeFormat("en-GB", { timeZone: s.timeZone, dateStyle: "long", timeStyle: "short" }).format(s.at) + ` (${s.timeZone})` },
          idempotencyKey: `deadline_changed:${s.id}:${s.at.getTime()}`,
          priority: "high",
          inboxType: "deadline",
          smsWorthy: true,
          actionUrl: s.actionUrl,
          relatedType: "step",
          relatedId: s.id,
        },
        now,
      );
    }
    return res;
  }

  async planLifecycle(u: UserActivityContext, now: Date): Promise<number> {
    await this.refresh(now);
    return (await this.insert(lifecycleCandidates(u, this.rules, now, this.extra))).length;
  }

  // ---------- run loop ----------
  /** One scheduler tick: send due reminders, retry queued deliveries, clean the inbox. */
  async tick(now: Date) {
    await this.refresh(now);
    let sent = 0;
    for (const r of await this.reminders.due(now)) {
      const res = await this.dispatch(r, now);
      if (res !== "deferred") sent++;
    }
    const retried = await this.processRetries(now);
    const cleaned = await this.inbox.cleanup(now);
    return { sent, retried, cleaned };
  }

  async notify(e: NotifyRequest, now: Date): Promise<Reminder | undefined> {
    const r = await this.reminders.insertIfAbsent({
      userId: e.userId,
      ruleKey: `notify:${e.templateKey}`,
      periodKey: e.idempotencyKey,
      scheduledAt: now,
      templateKey: e.templateKey,
      category: e.category,
      priority: e.priority ?? "normal",
      inboxType: e.inboxType ?? "system",
      smsWorthy: e.smsWorthy ?? false,
      vars: e.vars,
      actionUrl: e.actionUrl,
      actionLabel: e.actionLabel,
      relatedType: e.relatedType,
      relatedId: e.relatedId,
    });
    if (!r) return undefined; // duplicate
    await this.dispatch(r, now);
    return await this.reminders.get(r.id);
  }

  // ---------- dispatch ----------
  async dispatch(r: Reminder, now: Date): Promise<"sent" | "deferred" | "skipped"> {
    const contact = await this.d.directory.getContact(r.userId);
    if (!contact) {
      await this.reminders.update(r.id, { status: "skipped" });
      return "skipped";
    }
    const ent = await this.d.entitlements.getChannels(r.userId);
    const phone = await this.phones.get(r.userId);
    const vars: Record<string, string | number> = { name: contact.name, ...liveVars(r, now) };
    let rendered = render(r.templateKey, vars, this.templateOverrides);
    const plan = planChannels({
      entitlements: ent,
      contact,
      phone,
      category: r.category,
      smsWorthy: r.smsWorthy,
      now,
      smsCountrySupported: phone ? this.d.sms.supports(phone.e164) : undefined,
    });
    if (this.suppressedEmail.has(r.userId) && r.category !== "transactional") plan.email = false;

    if (plan.inapp) {
      await this.inbox.create(
        { userId: r.userId, type: r.inboxType, priority: r.priority, title: rendered.inapp.title, body: rendered.inapp.body, actionUrl: r.actionUrl, actionLabel: r.actionLabel, relatedType: r.relatedType, relatedId: r.relatedId, dedupeKey: r.id },
        now,
      );
    }
    if ((plan.email || plan.sms) && plan.quietDeferred) {
      await this.reminders.update(r.id, { scheduledAt: plan.sendAt });
      return "deferred";
    }
    await this.reminders.update(r.id, { status: "sent", sentAt: now });

    if (this.d.personalizer && rendered.sms === "") {
      const p = await this.d.personalizer.personalize({ templateKey: r.templateKey, locale: contact.locale, facts: vars }).catch(() => undefined);
      if (p?.body && copyViolations(p.body).length === 0 && p.body.length <= 600) rendered = { ...rendered, text: `${p.body}\n\n${EMAIL_FOOTER}` };
    }

    const queued: Delivery[] = [];
    let smsDelivery: Delivery | undefined;
    if (plan.sms && phone) {
      const route = this.d.sms.resolve(phone.e164, rendered.sms);
      if (route && rendered.sms) {
        smsDelivery = await this.deliveries.insert(
          { userId: r.userId, reminderId: r.id, notificationKey: r.periodKey, channel: "sms", provider: route.adapter.name, to: phone.e164, templateKey: r.templateKey, body: rendered.sms, status: "queued", attempts: 0, costMicroUsd: route.costMicroUsd, country: route.route.country },
          now,
        );
        queued.push(smsDelivery);
      }
    }
    const smsFailedUpFront = plan.sms && !smsDelivery;
    if (plan.email || smsFailedUpFront) {
      const u = this.d.unsubscribeUrl?.(r.userId);
      queued.push(
        await this.deliveries.insert(
          { userId: r.userId, reminderId: r.id, notificationKey: r.periodKey, channel: "email", provider: this.d.email.name, to: contact.email, templateKey: r.templateKey, subject: rendered.subject, body: u ? rendered.text + `\n\nUnsubscribe: ${u}` : rendered.text, status: "queued", attempts: 0, costMicroUsd: 0, fallbackFor: smsFailedUpFront ? "sms_unroutable" : undefined },
          now,
        ),
      );
    }
    for (const q of queued) await this.attempt(q.id, now);
    return "sent";
  }

  private async emailSentSince(since: Date): Promise<number> {
    return (await this.deliveries.list({ channel: "email", since })).filter((x) => x.sentAt && x.sentAt >= since).length;
  }

  /** Try one send for a queued delivery: honours opt-out, limits, retry policy and the SMS-to-email fallback. */
  async attempt(id: string, now: Date): Promise<void> {
    const dl = await this.deliveries.get(id);
    if (!dl || dl.status !== "queued") return;

    if (dl.channel === "sms") {
      const p = await this.phones.get(dl.userId);
      if (!p || p.optedOutAt || !p.smsOptIn || !p.verifiedAt) {
        await this.deliveries.update(id, { status: "failed", error: "opted_out", nextAttemptAt: undefined }, now); // STOP honoured: no fallback
        return;
      }
    } else {
      const hour = await this.emailSentSince(new Date(now.getTime() - HOUR_MS));
      const day = await this.emailSentSince(new Date(now.getTime() - DAY_MS));
      if (hour >= this.limits.perHour || day >= this.limits.perDay) {
        const wait = day >= this.limits.perDay ? HOUR_MS : HOUR_MS / 4; // re-check soon; limit rolls off over time
        await this.deliveries.update(id, { nextAttemptAt: new Date(now.getTime() + wait), error: "rate_limited" }, now);
        return;
      }
    }

    const res =
      dl.channel === "email"
        ? await this.d.email.send({ to: dl.to, subject: dl.subject ?? "", text: dl.body, idempotencyKey: dl.id })
        : await this.d.sms.resolve(dl.to, dl.body)!.adapter.send({ to: dl.to, body: dl.body, country: dl.country ?? "", idempotencyKey: dl.id });

    const attempts = dl.attempts + 1;
    if (res.ok) {
      await this.deliveries.update(id, { status: "sent", attempts, providerMessageId: res.providerMessageId, sentAt: now, nextAttemptAt: undefined, error: undefined }, now);
      if (dl.channel === "sms") await this.d.usage.recordSmsUsage({ userId: dl.userId, ref: dl.id, costMicroUsd: dl.costMicroUsd, country: dl.country ?? "" });
      return;
    }
    if (res.retryable && attempts <= RETRY.maxRetries) {
      await this.deliveries.update(id, { attempts, error: res.error, nextAttemptAt: new Date(now.getTime() + RETRY.delayMs) }, now);
      return;
    }
    await this.deliveries.update(id, { status: "failed", attempts, error: res.error, nextAttemptAt: undefined }, now);
    if (dl.channel === "sms") await this.emailFallback(dl, now);
  }

  async processRetries(now: Date): Promise<number> {
    const due = await this.deliveries.retryDue(now);
    for (const x of due) await this.attempt(x.id, now);
    return due.length;
  }

  private async emailFallback(sms: Delivery, now: Date) {
    const already = (await this.deliveries.list({ userId: sms.userId, reminderId: sms.reminderId, channel: "email" })).length > 0;
    if (already) return; // student already reaches us by email for this reminder
    const contact = await this.d.directory.getContact(sms.userId);
    const r = sms.reminderId ? await this.reminders.get(sms.reminderId) : undefined;
    if (!contact || !r) return;
    const rendered = render(r.templateKey, { name: contact.name, ...liveVars(r, now) }, this.templateOverrides);
    const e = await this.deliveries.insert(
      { userId: sms.userId, reminderId: sms.reminderId, notificationKey: sms.notificationKey, channel: "email", provider: this.d.email.name, to: contact.email, templateKey: r.templateKey, subject: rendered.subject, body: rendered.text, status: "queued", attempts: 0, costMicroUsd: 0, fallbackFor: sms.id },
      now,
    );
    await this.attempt(e.id, now);
  }

  // ---------- receipts, STOP ----------
  async applyReceipt(rc: Receipt, now: Date): Promise<void> {
    const dl = await this.deliveries.findByProviderId(rc.provider, rc.providerMessageId);
    if (!dl) return;
    if (RANK[dl.status] >= 9 || RANK[rc.status] <= RANK[dl.status]) return;
    await this.deliveries.update(dl.id, { status: rc.status, error: rc.error }, rc.at);
    if (rc.status === "bounced" || rc.status === "failed") {
      if (dl.channel === "email") this.suppressedEmail.add(dl.userId);
      else await this.emailFallback(dl, now);
    }
  }

  /** Inbound SMS from the provider webhook. STOP is honoured immediately, including queued messages. */
  async handleInboundSms(a: { from: string; body: string; at: Date }): Promise<{ action: "opted_out" | "opted_in" | "help" | "ignored"; reply?: string }> {
    const word = a.body.trim().toUpperCase().replace(/[^A-Z]/g, "");
    const phones = await this.phones.findByE164(a.from);
    if (STOP_WORDS.has(word)) {
      for (const p of phones) {
        await this.phones.upsert({ ...p, smsOptIn: false, optedOutAt: a.at });
        for (const q of await this.deliveries.list({ userId: p.userId, channel: "sms", status: "queued" })) await this.deliveries.update(q.id, { status: "failed", error: "opted_out", nextAttemptAt: undefined }, a.at);
      }
      return { action: "opted_out", reply: "You are unsubscribed from Uniplanr SMS. Reply START to resubscribe." };
    }
    if (START_WORDS.has(word)) {
      for (const p of phones) if (p.verifiedAt) await this.phones.upsert({ ...p, smsOptIn: true, optedOutAt: undefined });
      return { action: phones.length ? "opted_in" : "ignored", reply: phones.length ? "Uniplanr SMS reminders are back on. Reply STOP to opt out." : undefined };
    }
    if (word === "HELP") return { action: "help", reply: "Uniplanr reminders. Reply STOP to opt out. Manage settings in the app." };
    return { action: "ignored" };
  }

  async verifyPhone(p: PhoneNumber) {
    await this.phones.upsert(p);
  }

  // ---------- monitoring ----------
  /** Per-day delivery counts and SMS cost for the admin dashboard (UTC days, newest last). */
  async dailyStats(now: Date, days: number) {
    const all = await this.deliveries.list({ since: new Date(now.getTime() - days * DAY_MS) });
    const out: { date: string; sent: number; failed: number; queued: number; smsCostMicroUsd: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10);
      const rows = all.filter((d) => d.createdAt.toISOString().slice(0, 10) === date);
      out.push({
        date,
        sent: rows.filter((d) => RANK[d.status] >= 1 && RANK[d.status] < 9).length,
        failed: rows.filter((d) => d.status === "failed" || d.status === "bounced").length,
        queued: rows.filter((d) => d.status === "queued").length,
        smsCostMicroUsd: rows.filter((d) => d.channel === "sms" && d.sentAt).reduce((a, d) => a + d.costMicroUsd, 0),
      });
    }
    return out;
  }

  async checkAlerts(now: Date): Promise<Alert[]> {
    const out: Alert[] = [];
    const h = (await this.emailSentSince(new Date(now.getTime() - HOUR_MS))) / this.limits.perHour;
    const day = await this.emailSentSince(new Date(now.getTime() - DAY_MS)) / this.limits.perDay;
    if (h >= this.alertCfg.limitUsageRatio) out.push({ kind: "hourly_limit", value: h, message: `Email hourly limit at ${Math.round(h * 100)}%` });
    if (day >= this.alertCfg.limitUsageRatio) out.push({ kind: "daily_limit", value: day, message: `Email daily limit at ${Math.round(day * 100)}%` });
    const recent = (await this.deliveries.list({ since: new Date(now.getTime() - DAY_MS) })).filter((x) => x.updatedAt >= new Date(now.getTime() - DAY_MS) && x.status !== "queued");
    const bad = recent.filter((x) => x.status === "bounced" || x.status === "failed").length;
    if (recent.length >= this.alertCfg.minSample && bad / recent.length >= this.alertCfg.failureRatio) {
      const v = bad / recent.length;
      out.push({ kind: "failure_rate", value: v, message: `Delivery failure rate ${Math.round(v * 100)}%` });
    }
    return out;
  }
}

export { smsSegments };
