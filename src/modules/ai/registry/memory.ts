import { DEFAULT_SETTINGS } from "../types";
import type { GatewaySettings, ModelRecord, ProviderRecord, RouteVersion, TestReport, UsageRecord } from "../types";
import type { AiRegistryRepository, DebugSample, UsageFilter } from "./repository";

const clone = <T>(x: T): T => structuredClone(x);

export class InMemoryAiRegistry implements AiRegistryRepository {
  private providers = new Map<string, ProviderRecord>();
  private models = new Map<string, ModelRecord>();
  private routes: RouteVersion[] = [];
  private usage: UsageRecord[] = [];
  private reports: TestReport[] = [];
  private settings: GatewaySettings = clone(DEFAULT_SETTINGS);
  private samples: DebugSample[] = [];
  private audit: Awaited<ReturnType<AiRegistryRepository["listAudit"]>> = [];

  async listProviders() { return [...this.providers.values()].map(clone); }
  async getProvider(id: string) { const p = this.providers.get(id); return p ? clone(p) : null; }
  async upsertProvider(p: ProviderRecord) { this.providers.set(p.id, clone(p)); }

  private creds = new Map<string, { ciphertext: string; keyId: string }>();
  readonly providerTests = new Map<string, { ok: boolean; at: string }>();
  async setProviderCredential(id: string, c: { ciphertext: string; keyId: string } | null) { if (c) this.creds.set(id, { ...c }); else this.creds.delete(id); }
  async getProviderCredential(id: string) { const c = this.creds.get(id); return c ? { ...c } : null; }
  async recordProviderTest(id: string, ok: boolean, at: string) { this.providerTests.set(id, { ok, at }); }
  async purgeExpiredDebugSamples(now: string) {
    // In-memory samples carry no expiry column; keep the newest 200 as the retention bound.
    const n = Math.max(0, this.samples.length - 200); this.samples.splice(0, n); void now; return n;
  }

  async listModels() { return [...this.models.values()].map(clone); }
  async getModel(id: string) { const m = this.models.get(id); return m ? clone(m) : null; }
  async upsertModel(m: ModelRecord) { this.models.set(m.id, clone(m)); }

  async getActiveRoute(taskKey: string) {
    const r = this.routes.find((x) => x.taskKey === taskKey && x.status === "active");
    return r ? clone(r) : null;
  }
  async listRouteVersions(taskKey: string) {
    return this.routes.filter((x) => x.taskKey === taskKey).sort((a, b) => b.version - a.version).map(clone);
  }
  async listActiveRoutes() { return this.routes.filter((x) => x.status === "active").map(clone); }
  async addRouteVersion(input: Parameters<AiRegistryRepository["addRouteVersion"]>[0]) {
    const version = Math.max(0, ...this.routes.filter((x) => x.taskKey === input.taskKey).map((x) => x.version)) + 1;
    const rv: RouteVersion = {
      taskKey: input.taskKey, version, status: input.status, config: clone(input.config),
      createdAt: new Date().toISOString(), createdBy: input.createdBy, note: input.note,
    };
    this.routes.push(rv);
    return clone(rv);
  }
  async setRouteVersionStatus(taskKey: string, version: number, status: RouteVersion["status"]) {
    const r = this.routes.find((x) => x.taskKey === taskKey && x.version === version);
    if (!r) throw new Error(`route ${taskKey} v${version} not found`);
    r.status = status;
  }
  async activateRouteVersion(taskKey: string, version: number) {
    const target = this.routes.find((x) => x.taskKey === taskKey && x.version === version);
    if (!target) throw new Error(`route ${taskKey} v${version} not found`);
    for (const r of this.routes) if (r.taskKey === taskKey && r.status === "active") r.status = "superseded";
    target.status = "active";
    target.activatedAt = new Date().toISOString();
  }

  async appendUsage(u: UsageRecord) { this.usage.push(clone(u)); }
  async queryUsage(f: UsageFilter = {}) {
    return this.usage
      .filter((u) =>
        (!f.since || u.at >= f.since) && (!f.until || u.at < f.until) && (!f.taskKey || u.taskKey === f.taskKey) &&
        (!f.modelId || u.modelId === f.modelId) && (!f.userId || u.userId === f.userId) && (!f.plan || u.plan === f.plan))
      .map(clone);
  }

  async saveTestReport(r: TestReport) { this.reports.push(clone(r)); }
  async latestTestReport(modelId: string, taskKey: string) {
    const rs = this.reports.filter((r) => r.modelId === modelId && r.taskKey === taskKey).sort((a, b) => b.at.localeCompare(a.at));
    return rs[0] ? clone(rs[0]) : null;
  }

  async getSettings() { return clone(this.settings); }
  async saveSettings(s: GatewaySettings) { this.settings = clone(s); }

  async appendDebugSample(s: DebugSample) { this.samples.push(clone(s)); }
  async listDebugSamples() { return this.samples.map(clone); }
  async appendAudit(e: Parameters<AiRegistryRepository["appendAudit"]>[0]) { this.audit.push(clone(e)); }
  async listAudit() { return this.audit.map(clone); }
}
