import type { Db } from "./db";
import type { EventBus } from "./events";
import type { ModuleName } from "./config";
import type { AiApi } from "@/modules/ai";
import type { AccountsApi } from "@/modules/accounts";
import type { BillingApi } from "@/modules/billing";
import type { CatalogApi } from "@/modules/catalog";
import type { GuidesApi } from "@/modules/guides";
import type { KnowledgeApi } from "@/modules/knowledge";
import type { MatchingApi } from "@/modules/matching";
import type { NotificationsApi } from "@/modules/notifications";
import type { DocumentsApi } from "@/modules/documents";
import type { IngestionApi } from "@/modules/ingestion";
import type { AdminApi } from "@/modules/admin";
import type { ChatApi } from "@/modules/chat";

export interface ModuleApis {
  accounts: AccountsApi; catalog: CatalogApi; ingestion: IngestionApi; matching: MatchingApi; guides: GuidesApi; chat: ChatApi;
  documents: DocumentsApi; notifications: NotificationsApi; billing: BillingApi; knowledge: KnowledgeApi; admin: AdminApi; ai: AiApi;
}

/** `ai.run` as every non-ai module sees it (the gateway picks the model; callers pass a task key). */
export type AiRun = AiApi["run"];

/** Transactional mail (verify email, password reset, invite...) for accounts. Not the reminder pipeline. */
export interface MailerPort {
  send(msg: { to: string; template: string; data: Record<string, string> }): Promise<void>;
}
export interface SmsPort {
  send(to: string, text: string): Promise<void>;
}

/**
 * Everything the composition root hands to a module's optional `configure<Name>(deps)` export.
 * A module that wants real wiring exports `configureX(deps: ModuleDeps): void | Promise<void>` from its index.ts;
 * it picks what it needs. Calling order follows MODULE_ORDER, so a module may rely on the APIs of modules listed before it
 * (but not read them at import time). Modules never import each other; this object is the only door.
 */
export interface ModuleDeps {
  /** Prisma client (generated type) or null in memory mode. Schema `uniplanr` is already selected. */
  db: unknown | null;
  dbMode: Db["mode"];
  /** Already resolved fake/real APIs. Entries for modules not yet configured are still safe to call lazily. */
  apis: ModuleApis;
  /** ai.run bound to the gateway; use this to build explain/extract/draft functions. */
  aiRun: AiRun;
  mailer: MailerPort;
  sms: SmsPort;
  events: EventBus;
  /** Injected clock (MODULE_FAKE_NOW honoured by the default). */
  now: () => Date;
}

/** Optional extra exports the container looks for (structural; absent = skipped and reported). */
export interface ModuleHooks {
  /** `configure<Name>` is looked up by name; the shape is fixed by ModuleDeps. */
  /** admin: the central permission check and audit writer handed to accounts. */
  /** any module: contribute a GDPR/guest participant to accounts (`getDataParticipant`). */
  getDataParticipant?: () => { name: string; claim?(a: string, u: string): Promise<void>; export?(u: string): Promise<unknown>; delete?(u: string): Promise<void> };
  /** billing: payment webhooks (raw body). */
  handleWebhook?: (provider: string, req: { headers: Record<string, string | undefined>; rawBody: string }) => Promise<{ handled: boolean; action?: string; reason?: string }>;
  /** notifications: provider delivery receipts (Brevo events). */
  applyReceipts?: (receipts: ProviderReceipt[]) => Promise<void>;
  /** notifications: inbound SMS (STOP / START / HELP) from a provider webhook. */
  handleSmsInbound?: (from: string, text: string) => Promise<void>;
}
export interface ProviderReceipt {
  provider: string; providerMessageId: string; status: "delivered" | "opened" | "clicked" | "bounced" | "failed"; at: Date; error?: string;
}

/** Calling order for `configure<Name>`: dependencies first. */
export const MODULE_ORDER: readonly ModuleName[] = [
  "billing", "ai", "knowledge", "catalog", "matching", "guides", "ingestion", "notifications", "documents", "chat", "admin", "accounts",
] as const;

export type WiringStatus = "wired" | "skipped" | "unavailable" | "failed";
export interface WiringStep { step: string; status: WiringStatus; detail?: string }
