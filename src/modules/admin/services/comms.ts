import { AppError } from "@/contracts";
import type { AdminContext } from "../guard";
import type { AdminState } from "../store";
import type * as T from "../types";

const VAR = /\{\{\s*(\w+)\s*\}\}/g;
export const renderTemplate = (tpl: string, vars: Record<string, string>) => tpl.replace(VAR, (_m, k: string) => vars[k] ?? `{{${k}}}`);
export const extractVars = (...parts: string[]) => [...new Set(parts.flatMap((p) => [...p.matchAll(VAR)].map((m) => m[1]!)))];

export function createCommsService(s: AdminState) {
  return {
    source: "demo" as "demo" | "real",
    templates: (): T.EmailTemplate[] | Promise<T.EmailTemplate[]> => s.templates,
    template: (key: string): T.EmailTemplate | null | Promise<T.EmailTemplate | null> => s.templates.find((t) => t.key === key) ?? null,
    async saveTemplate(ctx: AdminContext, input: { key: string; name: string; subject: string; body: string; channel: T.EmailTemplate["channel"] }) {
      const vars = extractVars(input.subject, input.body);
      if (input.channel === "sms" && input.body.length > 480) throw new AppError("validation_failed", "SMS body over 480 characters (3 segments)", { details: { field: "body" } });
      const ex = s.templates.find((t) => t.key === input.key); const before = ex ? { ...ex } : undefined;
      const next: T.EmailTemplate = { ...input, vars, updatedAt: ctx.at, updatedBy: ctx.actor.userId };
      if (ex) Object.assign(ex, next); else s.templates.push(next);
      await ctx.write("email.template.save", { type: "email_template", id: input.key }, { before, after: next });
    },
    preview(key: string, vars: Record<string, string>): { subject: string; body: string } | Promise<{ subject: string; body: string }> {
      const t = s.templates.find((x) => x.key === key); if (!t) throw new AppError("not_found", "Template not found");
      const sample = Object.fromEntries(t.vars.map((v) => [v, vars[v] ?? `<${v}>`]));
      return { subject: renderTemplate(t.subject, sample), body: renderTemplate(t.body, sample) };
    },
    async testSend(ctx: AdminContext, input: { key: string; to: string }) {
      if (!/^[^@\s]+@[^@\s]+$/.test(input.to)) throw new AppError("validation_failed", "Invalid address", { details: { field: "to" } });
      s.queue.unshift({ id: `q${s.queue.length + 1}`, to: input.to, templateKey: input.key, channel: "email", status: "queued", attempts: 0, at: ctx.at });
      await ctx.write("email.test_send", { type: "email_template", id: input.key }, { after: { to: input.to } });
    },
    rules: (): T.EmailRule[] | Promise<T.EmailRule[]> => s.rules,
    async setRule(ctx: AdminContext, input: { key: string; enabled?: boolean; cadence?: string }) {
      const r = s.rules.find((x) => x.key === input.key); if (!r) throw new AppError("not_found", "Rule not found");
      const before = { enabled: r.enabled, cadence: r.cadence }; if (input.enabled != null) r.enabled = input.enabled; if (input.cadence) r.cadence = input.cadence;
      await ctx.write("email.rule.update", { type: "email_rule", id: r.key }, { before, after: { enabled: r.enabled, cadence: r.cadence } });
    },
    queue: (f: { status?: T.QueueItem["status"]; channel?: "email" | "sms" } = {}): T.QueueItem[] | Promise<T.QueueItem[]> => s.queue.filter((q) => (!f.status || q.status === f.status) && (!f.channel || q.channel === f.channel)),
    async retry(ctx: AdminContext, id: string) {
      const q = s.queue.find((x) => x.id === id); if (!q) throw new AppError("not_found", "Item not found");
      if (q.status !== "failed" && q.status !== "bounced") throw new AppError("conflict", "Only failed or bounced items can be retried");
      q.status = "queued"; q.attempts += 1; q.error = undefined;
      await ctx.write("email.queue.retry", { type: "queue_item", id });
    },
    stats(): { sent: number; failed: number; failurePct: number; smsCostMicroUsd: number } | Promise<{ sent: number; failed: number; failurePct: number; smsCostMicroUsd: number }> {
      const sent = s.queue.filter((q) => q.status === "sent" || q.status === "delivered").length;
      const failed = s.queue.filter((q) => q.status === "failed" || q.status === "bounced").length;
      return { sent, failed, failurePct: Math.round((failed / Math.max(1, sent + failed)) * 1000) / 10, smsCostMicroUsd: s.queue.reduce((a, q) => a + (q.costMicroUsd ?? 0), 0) };
    },
    settings: (): T.CommsSettings | Promise<T.CommsSettings> => s.comms,
    async saveSettings(ctx: AdminContext, patch: Partial<T.CommsSettings>) {
      const before = { ...s.comms }; Object.assign(s.comms, patch);
      await ctx.write("email.settings.save", { type: "settings", id: "comms" }, { before, after: s.comms });
    },
    async testProvider(ctx: AdminContext, which: "brevo" | "sms") {
      await ctx.write("email.provider.test", { type: "provider", id: which }, { after: { ok: true } });
      return { ok: true, at: ctx.at, note: "fake adapter: connected" };
    },
  };
}

export function createSystemService(s: AdminState) {
  return {
    source: "demo" as "demo" | "real",
    flags: (): T.FeatureFlag[] | Promise<T.FeatureFlag[]> => s.flags,
    async setFlag(ctx: AdminContext, input: { key: string; enabled: boolean; rolloutPct: number }) {
      const f = s.flags.find((x) => x.key === input.key); if (!f) throw new AppError("not_found", "Flag not found");
      if (input.rolloutPct < 0 || input.rolloutPct > 100) throw new AppError("validation_failed", "Rollout is 0-100", { details: { field: "rolloutPct" } });
      const before = { enabled: f.enabled, rolloutPct: f.rolloutPct }; f.enabled = input.enabled; f.rolloutPct = input.rolloutPct; f.updatedAt = ctx.at; f.updatedBy = ctx.actor.userId;
      await ctx.write("system.flag.set", { type: "feature_flag", id: f.key }, { before, after: { enabled: f.enabled, rolloutPct: f.rolloutPct } });
    },
    site: (): T.SiteSettings | Promise<T.SiteSettings> => s.site,
    async saveSite(ctx: AdminContext, patch: Partial<T.SiteSettings>) {
      // No secrets are editable here (LEGACY_PARITY M16).
      const before = { ...s.site }; Object.assign(s.site, patch);
      await ctx.write("system.settings.save", { type: "settings", id: "site" }, { before, after: s.site });
    },
    jobs: (): T.JobRow[] | Promise<T.JobRow[]> => s.jobs,
    async retryJob(ctx: AdminContext, id: string, _trigger?: (name: string) => Promise<void>) {
      const j = s.jobs.find((x) => x.id === id); if (!j) throw new AppError("not_found", "Job not found");
      j.status = "queued"; j.retries += 1; j.error = undefined;
      await ctx.write("system.job.retry", { type: "job", id });
    },
  };
}

export function createAiConsoleService(s: AdminState) {
  const model = (id: string) => { const m = s.aiModels.find((x) => x.id === id); if (!m) throw new AppError("not_found", "Model not found"); return m; };
  return {
    drafts: () => s.aiRoutes.filter((r) => !r.active && r.updatedAt >= "2026-12-22"),
    providers: () => s.aiProviders, models: () => s.aiModels, routes: () => s.aiRoutes.filter((r) => r.active), routeVersions: (task: string) => s.aiRoutes.filter((r) => r.task === task).sort((a, b) => b.version - a.version),
    settings: () => s.aiSettings, health: () => s.aiHealth,
    spend(groupBy: "task" | "model" | "plan"): T.AiSpendRow[] {
      const m = new Map<string, T.AiSpendRow>();
      for (const r of s.aiSpend) { const k = r[groupBy]; const x = m.get(k) ?? { key: k, costMicroUsd: 0, calls: 0 }; x.costMicroUsd += r.costMicroUsd; x.calls += r.calls; m.set(k, x); }
      return [...m.values()].sort((a, b) => b.costMicroUsd - a.costMicroUsd);
    },
    totalSpend: () => s.aiSpend.reduce((a, r) => a + r.costMicroUsd, 0),
    async testProvider(ctx: AdminContext, id: string) {
      const p = s.aiProviders.find((x) => x.id === id); if (!p) throw new AppError("not_found", "Provider not found");
      p.lastTestAt = ctx.at; p.lastTestOk = p.keyStatus !== "missing";
      await ctx.write("ai.provider.test", { type: "ai_provider", id }, { after: { ok: p.lastTestOk } }); return { ok: p.lastTestOk };
    },
    async setModelStatus(ctx: AdminContext, input: { modelId: string; status: T.AiModelRow["status"]; reason?: string }) {
      const m = model(input.modelId);
      // test-before-activate: a model can only go active after passing a test on at least one task.
      if (input.status === "active" && Object.keys(m.tested).length === 0) throw new AppError("conflict", "Run a test against a task before activating this model");
      const before = { status: m.status }; m.status = input.status;
      await ctx.write("ai.model.status", { type: "ai_model", id: m.id }, { before, after: { status: m.status } }, input.reason);
    },
    async testModel(ctx: AdminContext, input: { modelId: string; task: T.AiRouteRow["task"] }) {
      const m = model(input.modelId); const passRate = 0.96; // real: golden prompts via WS-N createAiAdmin.testModel
      m.tested[input.task] = { at: ctx.at, passRate };
      await ctx.write("ai.model.test", { type: "ai_model", id: m.id }, { after: { task: input.task, passRate } }); return { passRate };
    },
    async draftRoute(ctx: AdminContext, input: { task: T.AiRouteRow["task"]; primaryModelId: string; fallbackModelIds: string[]; canaryPercent?: number }) {
      const p = model(input.primaryModelId);
      if (input.fallbackModelIds.includes(input.primaryModelId)) throw new AppError("validation_failed", "Fallback must differ from primary", { details: { field: "fallbackModelIds" } });
      const prev = s.aiRoutes.filter((r) => r.task === input.task);
      const route: T.AiRouteRow = { id: `rt${s.aiRoutes.length + 1}`, task: input.task, version: Math.max(0, ...prev.map((r) => r.version)) + 1, primaryModelId: p.id, fallbackModelIds: input.fallbackModelIds.map((id) => model(id).id), planOverrides: {}, canaryPercent: input.canaryPercent ?? 0, updatedAt: ctx.at, updatedBy: ctx.actor.userId, active: false };
      s.aiRoutes.push(route);
      await ctx.write("ai.route.draft", { type: "ai_route", id: route.id }, { after: route }); return route;
    },
    async promoteRoute(ctx: AdminContext, routeId: string) {
      const r = s.aiRoutes.find((x) => x.id === routeId); if (!r) throw new AppError("not_found", "Route not found");
      const pm = model(r.primaryModelId);
      if (pm.status !== "active") throw new AppError("conflict", "Primary model must be active");
      if (!pm.tested[r.task]) throw new AppError("conflict", "Primary model has not been tested for this task");
      for (const o of s.aiRoutes) if (o.task === r.task) o.active = false;
      r.active = true; await ctx.write("ai.route.promote", { type: "ai_route", id: r.id }, { after: { task: r.task, version: r.version } });
    },
    async rollback(ctx: AdminContext, task: string) {
      const vs = s.aiRoutes.filter((x) => x.task === task).sort((a, b) => b.version - a.version); const cur = vs.find((v) => v.active); const prev = vs.find((v) => v.version < (cur?.version ?? 0));
      if (!prev) throw new AppError("conflict", "No earlier version"); if (cur) cur.active = false; prev.active = true;
      await ctx.write("ai.route.rollback", { type: "ai_route", id: prev.id }, { before: { version: cur?.version }, after: { version: prev.version } });
    },
    async setKillSwitch(ctx: AdminContext, input: { scope: "global" | "model"; modelId?: string; on: boolean; reason: string }) {
      if (input.scope === "global") { const before = s.aiSettings.globalKillSwitch; s.aiSettings.globalKillSwitch = input.on; await ctx.write("ai.killswitch.global", { type: "ai_settings", id: "global" }, { before, after: input.on }, input.reason); }
      else { const m = model(input.modelId ?? ""); const before = m.status; m.status = input.on ? "disabled" : "active"; await ctx.write("ai.killswitch.model", { type: "ai_model", id: m.id }, { before, after: m.status }, input.reason); }
    },
  };
}
