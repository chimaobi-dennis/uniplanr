/**
 * Email templates, rules, queue and send limits on the real database. Templates, rules and settings are the notifications module's own
 * repositories over `email_template`, `email_rule` and `setting`, so what an operator saves here is exactly what the next send reads.
 * Template copy is checked against the copy policy (Uniplanr never submits applications or collects university fees) before it is saved.
 */
import { AppError } from "@/contracts";
import {
  DEFAULT_ALERTS, DEFAULT_LIMITS, DEFAULT_QUIET_HOURS, TEMPLATES, copyViolations, defaultRules,
  type PrismaRuleRepo, type PrismaSettingsRepo, type PrismaTemplateRepo, type NotificationSettings,
} from "@/modules/notifications";
import { SITE_DEFAULTS, SITE_KEY, invalidateSystemSettings } from "../../_shared/system-settings";
import type { AdminContext } from "../guard";
import type { SqlTx } from "../sql-audit";
import type * as T from "../types";
import { extractVars, renderTemplate } from "./comms";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
const human = (k: string) => k.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());
const hhmm = (h: number) => `${String(h).padStart(2, "0")}:00`;
const hourOf = (s: string) => Math.min(23, Math.max(0, Number(s.slice(0, 2)) || 0));
const SAMPLE: Record<string, string> = { name: "Ada", title: "Submit your application", programme: "MSc Computer Science", dueLocal: "15 Jan 2027, 23:59", daysLeft: "7", daysOverdue: "2", summary: "the English requirement", place: "Stockholm", note: "Let's talk this week", receiptId: "R-1001", amount: "USD 15.00", plan: "Pro" };

export interface CommsRepos { templates: PrismaTemplateRepo; rules: PrismaRuleRepo; settings: PrismaSettingsRepo }
export interface CommsEmailPort { name: string; send(m: { to: string; subject: string; text: string; html?: string; idempotencyKey: string }): Promise<{ ok: true } | { ok: false; error: string }> }

export function createSqlCommsOverrides(db: SqlTx, repos: CommsRepos, email: () => CommsEmailPort | undefined = () => undefined) {
  const q = <X = Record<string, unknown>>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);
  const settings = async (): Promise<NotificationSettings> => repos.settings.load({ limits: DEFAULT_LIMITS, alerts: DEFAULT_ALERTS, quietHours: { ...DEFAULT_QUIET_HOURS }, smsCaps: {} } as NotificationSettings);
  const site = async () => ({ ...SITE_DEFAULTS, ...((await q<{ value: object }>("SELECT value FROM setting WHERE key = $1", SITE_KEY))[0]?.value ?? {}) });
  const templates = async (): Promise<T.EmailTemplate[]> => {
    const saved = new Map((await repos.templates.list() as { key: string; locale: string; subject: string; body: string; updatedAt: Date; updatedBy: string | null }[]).filter((r) => r.locale === "en").map((r) => [r.key, r]));
    return Object.entries(TEMPLATES).map(([key, def]) => {
      const s = saved.get(key);
      const subject = s?.subject ?? def.subject, body = s?.body ?? def.body;
      return { key, name: human(key), subject, body, vars: extractVars(subject, body), updatedAt: s ? iso(s.updatedAt) : "", updatedBy: s?.updatedBy ?? "", channel: "email" as const };
    });
  };
  const statusOf = (s: string): T.QueueItem["status"] => (s === "opened" || s === "clicked" ? "delivered" : (s as T.QueueItem["status"]));

  return {
    source: "real" as const,
    templates,
    template: async (key: string) => (await templates()).find((t) => t.key === key) ?? null,
    async saveTemplate(ctx: AdminContext, input: { key: string; name: string; subject: string; body: string; channel: T.EmailTemplate["channel"] }) {
      if (!TEMPLATES[input.key]) throw new AppError("validation_failed", "Only the built-in message templates can be edited. Each one is sent by a specific rule.", { details: { field: "key" } });
      if (input.channel !== "email") throw new AppError("validation_failed", "Only the email subject and body are editable. SMS and in-app text stay as shipped.", { details: { field: "channel" } });
      if (!input.subject.trim()) throw new AppError("validation_failed", "A subject is required", { details: { field: "subject" } });
      const bad = copyViolations(`${input.subject}\n${input.body}`);
      if (bad.length) throw new AppError("validation_failed", "This text breaks the copy policy: Uniplanr guides, it does not submit applications or collect university fees.", { details: { field: "body" } });
      const unknown = extractVars(input.subject, input.body).filter((v) => !(v in SAMPLE) && !extractVars(TEMPLATES[input.key]!.subject, TEMPLATES[input.key]!.body).includes(v));
      if (unknown.length) throw new AppError("validation_failed", `Unknown variable${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`, { details: { field: "body" } });
      const before = (await templates()).find((t) => t.key === input.key);
      await repos.templates.upsert({ key: input.key, subject: input.subject, body: input.body, updatedBy: UUID.test(ctx.actor.userId) ? ctx.actor.userId : null });
      await ctx.write("email.template.save", { type: "email_template", id: input.key }, { before: before && { subject: before.subject, body: before.body }, after: { subject: input.subject, body: input.body } });
    },
    async preview(key: string, vars: Record<string, string>) {
      const t = (await templates()).find((x) => x.key === key); if (!t) throw new AppError("not_found", "Template not found");
      const sample = Object.fromEntries(t.vars.map((v) => [v, vars[v] ?? SAMPLE[v] ?? `<${v}>`]));
      return { subject: renderTemplate(t.subject, sample), body: renderTemplate(t.body, sample) };
    },
    async testSend(ctx: AdminContext, input: { key: string; to: string }) {
      if (!/^[^@\s]+@[^@\s]+$/.test(input.to)) throw new AppError("validation_failed", "Invalid address", { details: { field: "to" } });
      const mail = email();
      if (!mail || mail.name !== "brevo") throw new AppError("conflict", "No email provider is configured (BREVO_API_KEY), so nothing was sent");
      const p = await this.preview(input.key, {});
      const r = await mail.send({ to: input.to, subject: `[Test] ${p.subject}`, text: p.body, idempotencyKey: `admin-test-${input.key}-${ctx.at}` });
      if (!r.ok) throw new AppError("conflict", `The provider refused the test message: ${r.error}`);
      await ctx.write("email.test_send", { type: "email_template", id: input.key }, { after: { to: input.to } });
    },
    async rules(): Promise<T.EmailRule[]> {
      const rows = new Map((await repos.rules.list() as { key: string; lastRunAt: Date | null }[]).map((r) => [r.key, r]));
      const live = await repos.rules.load();
      return Object.values(live).map((r) => ({
        key: r.key, name: human(r.key), enabled: r.enabled,
        cadence: r.offsetsDays.length ? r.offsetsDays.join(", ") : "event-driven",
        channels: ["email", "in-app", ...(r.smsWorthy ? ["sms (Pro and Premium)"] : [])], templateKey: r.templateKey,
        ...(rows.get(r.key)?.lastRunAt ? { lastRunAt: iso(rows.get(r.key)!.lastRunAt) } : {}),
      }));
    },
    /** `cadence` is a comma-separated list of day offsets from the anchor (negative = before). Event-driven rules have none. */
    async setRule(ctx: AdminContext, input: { key: string; enabled?: boolean; cadence?: string }) {
      const base = defaultRules()[input.key];
      if (!base) throw new AppError("not_found", "Rule not found");
      const existing = ((await repos.rules.list()) as { key: string; enabled: boolean; config: Record<string, unknown> | null }[]).find((r) => r.key === input.key);
      const live = (await repos.rules.load())[input.key]!;
      let offsets = live.offsetsDays;
      if (input.cadence !== undefined && input.cadence.trim() !== "event-driven") {
        const parts = input.cadence.split(",").map((s) => s.trim()).filter(Boolean);
        const nums = parts.map(Number);
        if (!parts.length || nums.some((n) => !Number.isInteger(n) || Math.abs(n) > 365)) throw new AppError("validation_failed", "Use whole numbers of days, separated by commas (for example -14, -7, -1)", { details: { field: "cadence" } });
        if (base.offsetsDays.length === 0) throw new AppError("validation_failed", "This rule is event-driven and has no day offsets", { details: { field: "cadence" } });
        offsets = [...new Set(nums)].sort((a, b) => a - b);
      }
      const enabled = input.enabled ?? live.enabled;
      await repos.rules.upsert({ key: input.key, name: human(input.key), enabled, config: { ...(existing?.config ?? {}), offsetsDays: offsets }, templateKey: live.templateKey, updatedBy: UUID.test(ctx.actor.userId) ? ctx.actor.userId : null });
      await ctx.write("email.rule.update", { type: "email_rule", id: input.key }, { before: { enabled: live.enabled, offsetsDays: live.offsetsDays }, after: { enabled, offsetsDays: offsets } });
    },
    async queue(f: { status?: T.QueueItem["status"]; channel?: "email" | "sms" } = {}): Promise<T.QueueItem[]> {
      const w: string[] = ["d.channel::text IN ('email','sms')"]; const v: unknown[] = [];
      if (f.channel) { v.push(f.channel); w.push(`d.channel::text = $${v.length}`); }
      if (f.status) { v.push(f.status === "delivered" ? ["delivered", "opened", "clicked"] : [f.status]); w.push(`d.status::text = ANY($${v.length}::text[])`); }
      const rows = await q(`SELECT d.id::text, COALESCE(d.recipient, u.email, '') AS to_addr, COALESCE(d.template_key, d.notification_key, '') AS tpl, d.channel::text AS channel, d.status::text AS status,
        d.attempts, COALESCE(d.sent_at, d.queued_at) AS at, d.error, d.cost_micros FROM notification_delivery d LEFT JOIN app_user u ON u.id = d.user_id
        WHERE ${w.join(" AND ")} ORDER BY d.queued_at DESC LIMIT 200`, ...v);
      return rows.map((r) => ({ id: String(r.id), to: String(r.to_addr), templateKey: String(r.tpl), channel: r.channel as "email" | "sms", status: statusOf(String(r.status)), attempts: Number(r.attempts), at: iso(r.at),
        ...(r.error ? { error: String(r.error) } : {}), ...(r.cost_micros ? { costMicroUsd: Number(r.cost_micros) } : {}) }));
    },
    async retry(ctx: AdminContext, id: string) {
      if (!UUID.test(id)) throw new AppError("not_found", "Item not found");
      const n = await db.$executeRawUnsafe("UPDATE notification_delivery SET status = 'queued', next_attempt_at = now(), error = NULL WHERE id = $1::uuid AND status IN ('failed','bounced')", id);
      if (!n) { const [r] = await q("SELECT status::text FROM notification_delivery WHERE id = $1::uuid", id); throw r ? new AppError("conflict", "Only failed or bounced items can be retried") : new AppError("not_found", "Item not found"); }
      await ctx.write("email.queue.retry", { type: "queue_item", id });
    },
    async stats() {
      const [r] = await q(`SELECT count(*) FILTER (WHERE status IN ('sent','delivered','opened','clicked'))::int AS sent, count(*) FILTER (WHERE status IN ('failed','bounced'))::int AS failed,
        COALESCE(sum(cost_micros) FILTER (WHERE channel::text = 'sms'), 0) AS sms_cost FROM notification_delivery WHERE queued_at > now() - interval '30 days' AND channel::text IN ('email','sms')`);
      const sent = Number(r?.sent ?? 0), failed = Number(r?.failed ?? 0);
      return { sent, failed, failurePct: Math.round((failed / Math.max(1, sent + failed)) * 1000) / 10, smsCostMicroUsd: Number(r?.sms_cost ?? 0) };
    },
    async settings(): Promise<T.CommsSettings> {
      const [s, st] = await Promise.all([settings(), site()]);
      return { dailySendLimit: s.limits.perDay, alertThresholdFailurePct: Math.round(s.alerts.failureRatio * 1000) / 10, quietHoursStart: hhmm(s.quietHours.startHour), quietHoursEnd: hhmm(s.quietHours.endHour), supportWhatsApp: st.supportWhatsApp, supportHours: st.supportHours };
    },
    async saveSettings(ctx: AdminContext, patch: Partial<T.CommsSettings>) {
      const before = await this.settings();
      const cur = await settings();
      const by = UUID.test(ctx.actor.userId) ? ctx.actor.userId : null;
      if (patch.dailySendLimit !== undefined) await repos.settings.set("limits", { ...cur.limits, perDay: patch.dailySendLimit, perHour: Math.min(cur.limits.perHour, patch.dailySendLimit) }, by);
      if (patch.alertThresholdFailurePct !== undefined) await repos.settings.set("alerts", { ...cur.alerts, failureRatio: patch.alertThresholdFailurePct / 100 }, by);
      if (patch.quietHoursStart !== undefined || patch.quietHoursEnd !== undefined) await repos.settings.set("quietHours", { startHour: hourOf(patch.quietHoursStart ?? hhmm(cur.quietHours.startHour)), endHour: hourOf(patch.quietHoursEnd ?? hhmm(cur.quietHours.endHour)) }, by);
      if (patch.supportWhatsApp !== undefined || patch.supportHours !== undefined) {
        const next = { ...(await site()), ...(patch.supportWhatsApp !== undefined ? { supportWhatsApp: patch.supportWhatsApp } : {}), ...(patch.supportHours !== undefined ? { supportHours: patch.supportHours } : {}) };
        await db.$executeRawUnsafe(`INSERT INTO setting (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3::uuid, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, SITE_KEY, JSON.stringify(next), by);
        invalidateSystemSettings();
      }
      await ctx.write("email.settings.save", { type: "settings", id: "comms" }, { before, after: await this.settings() });
    },
    /** Reports what is configured. It does not send anything: use "Send test" on a template for a live check. */
    async testProvider(ctx: AdminContext, which: "brevo" | "sms") {
      const mail = email();
      const ok = which === "brevo" ? mail?.name === "brevo" : false;
      const note = which === "brevo" ? (ok ? "Brevo API key is set. Use Send test on a template for a live check." : "No Brevo API key is configured (BREVO_API_KEY).") : "SMS is not probed from the console. It is sent only to verified, opted-in Pro and Premium users.";
      await ctx.write("email.provider.test", { type: "provider", id: which }, { after: { ok } });
      return { ok, at: ctx.at, note };
    },
  };
}
