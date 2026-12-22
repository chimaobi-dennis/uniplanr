import type {
  GatewaySettings,
  ModelRecord,
  ProviderRecord,
  RouteConfig,
  RouteVersion,
  TestReport,
  UsageRecord,
} from "../types";

export interface UsageFilter {
  since?: string;
  until?: string;
  taskKey?: string;
  modelId?: string;
  userId?: string;
  plan?: string;
}

export interface DebugSample {
  at: string;
  taskKey: string;
  modelId: string;
  /** Already redacted. */
  request: string;
  response: string;
}

/**
 * Persistence port for the registry. In-memory implementation first; the Prisma-backed one maps onto
 * WS-A's AiProvider/AiModel/AiRoute/AiRouteVersion/AiUsage tables.
 */
export interface AiRegistryRepository {
  listProviders(): Promise<ProviderRecord[]>;
  getProvider(id: string): Promise<ProviderRecord | null>;
  upsertProvider(p: ProviderRecord): Promise<void>;
  /** Write-only encrypted key (envelope JSON). Never returned by listProviders/getProvider. */
  setProviderCredential(id: string, c: { ciphertext: string; keyId: string } | null): Promise<void>;
  getProviderCredential(id: string): Promise<{ ciphertext: string; keyId: string } | null>;
  recordProviderTest(id: string, ok: boolean, at: string): Promise<void>;

  listModels(): Promise<ModelRecord[]>;
  getModel(id: string): Promise<ModelRecord | null>;
  upsertModel(m: ModelRecord): Promise<void>;

  /** Active route version for a task, or null. */
  getActiveRoute(taskKey: string): Promise<RouteVersion | null>;
  listRouteVersions(taskKey: string): Promise<RouteVersion[]>;
  listActiveRoutes(): Promise<RouteVersion[]>;
  /** Append a new version (next number) with the given status. */
  addRouteVersion(input: { taskKey: string; config: RouteConfig; createdBy: string; note: string; status: RouteVersion["status"] }): Promise<RouteVersion>;
  setRouteVersionStatus(taskKey: string, version: number, status: RouteVersion["status"]): Promise<void>;
  /** Make `version` the single active one (previous active becomes superseded). */
  activateRouteVersion(taskKey: string, version: number): Promise<void>;

  appendUsage(u: UsageRecord): Promise<void>;
  queryUsage(f?: UsageFilter): Promise<UsageRecord[]>;

  saveTestReport(r: TestReport): Promise<void>;
  latestTestReport(modelId: string, taskKey: string): Promise<TestReport | null>;

  getSettings(): Promise<GatewaySettings>;
  saveSettings(s: GatewaySettings): Promise<void>;

  appendDebugSample(s: DebugSample): Promise<void>;
  listDebugSamples(): Promise<DebugSample[]>;
  /** Delete samples past their expiry (retention). Returns how many were removed. */
  purgeExpiredDebugSamples(now: string): Promise<number>;
  /** Audit trail for admin writes (WS-J may route this to the real audit log). */
  appendAudit(e: { at: string; actor: string; action: string; target: string; before?: unknown; after?: unknown }): Promise<void>;
  listAudit(): Promise<Array<{ at: string; actor: string; action: string; target: string; before?: unknown; after?: unknown }>>;
}
