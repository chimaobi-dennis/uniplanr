import * as accountsMod from "@/modules/accounts";
import * as adminMod from "@/modules/admin";
import * as aiMod from "@/modules/ai";
import * as billingMod from "@/modules/billing";
import * as catalogMod from "@/modules/catalog";
import * as chatMod from "@/modules/chat";
import * as documentsMod from "@/modules/documents";
import * as guidesMod from "@/modules/guides";
import * as ingestionMod from "@/modules/ingestion";
import * as knowledgeMod from "@/modules/knowledge";
import * as matchingMod from "@/modules/matching";
import * as notificationsMod from "@/modules/notifications";
import {
  MODULE_NAMES, appEnv, assertProductionReady, isBuildPhase, productionProblems, resolveModes,
  type AppEnvName, type EnvRecord, type ModuleModes, type ModuleName,
} from "./config";
import { createDb, type Db } from "./db";
import { createEventBus, type EventBus } from "./events";
import { wireCatalogRevalidation, type RevalidateFn } from "./revalidate";
import { MODULE_ORDER, type MailerPort, type ModuleApis, type ModuleDeps, type ModuleHooks, type SmsPort, type WiringStep } from "./ports";
import type { CatalogApi } from "@/modules/catalog";
import { logger } from "@/lib/log/logger";
import { setRateLimitDb } from "@/lib/rate-limit";

type Loaders = { [K in ModuleName]: () => ModuleApis[K] };
type Namespace = Record<string, unknown>;

/** Default loaders: each module's own `getX()` (selected by MODULE_<NAME>, see src/modules/_shared/select.ts). */
const defaultLoaders: Loaders = {
  accounts: accountsMod.getAccounts, catalog: catalogMod.getCatalog, ingestion: ingestionMod.getIngestion, matching: matchingMod.getMatching,
  guides: guidesMod.getGuides, chat: chatMod.getChat, documents: documentsMod.getDocuments, notifications: notificationsMod.getNotifications,
  billing: billingMod.getBilling, knowledge: knowledgeMod.getKnowledge, admin: adminMod.getAdmin, ai: aiMod.getAi,
};
const namespaces: Record<ModuleName, Namespace> = {
  accounts: accountsMod, catalog: catalogMod, ingestion: ingestionMod, matching: matchingMod, guides: guidesMod, chat: chatMod,
  documents: documentsMod, notifications: notificationsMod, billing: billingMod, knowledge: knowledgeMod, admin: adminMod, ai: aiMod,
};

const pascal = (n: string) => n[0]!.toUpperCase() + n.slice(1);

export interface Container {
  readonly appEnv: AppEnvName;
  readonly modes: ModuleModes;
  readonly db: Db;
  readonly events: EventBus;
  readonly apis: ModuleApis;
  /** Wiring performed (or not) at start-up. Names only, no secrets. Exposed by /api/health. */
  readonly wiring: readonly WiringStep[];
  /** Real modules that run on in-memory repositories (no Prisma wiring yet). */
  readonly memoryBacked: readonly ModuleName[];
  readonly hooks: { billing: ModuleHooks; notifications: ModuleHooks };
  readonly deps: ModuleDeps;
  /** Problems that would stop a production start. Empty = ready. */
  readonly problems: () => string[];
  dispose(): Promise<void>;
}

export interface ContainerOptions {
  env?: EnvRecord;
  /** Test seam: replace how a module is obtained. */
  loaders?: Partial<Loaders>;
  /** Test seam: replace a module's export namespace (to supply `configureX` / hooks). */
  namespaces?: Partial<Record<ModuleName, Namespace>>;
  db?: Db;
  mailer?: MailerPort;
  sms?: SmsPort;
  revalidate?: RevalidateFn;
  now?: () => Date;
  /** Skip the production guard (used by tests that inspect `problems()` themselves). */
  skipGuard?: boolean;
}

const loudMail = (kind: string): never => { throw new Error(`${kind} is not configured: notifications must be real in production`); };

function defaultMailer(env: EnvRecord): MailerPort {
  return { async send(m) { if (appEnv(env) === "production") loudMail("transactional mail"); /* dev/test: swallow */ void m; } };
}
function defaultSms(env: EnvRecord): SmsPort {
  return { async send() { if (appEnv(env) === "production") loudMail("SMS"); } };
}

/** Wrap catalog writes so `edition.published|changed` reaches subscribers (cache revalidation, notifications). */
export function withCatalogEvents(catalog: CatalogApi, events: EventBus): CatalogApi {
  const slugOf = async (id: string) => {
    try { return ((await catalog.getEdition(id)) as { program?: { slug?: string } } | null)?.program?.slug; } catch { return undefined; }
  };
  return new Proxy(catalog, {
    get(target, prop, receiver) {
      const orig = Reflect.get(target, prop, receiver) as unknown;
      if (prop === "publishEdition" && typeof orig === "function") {
        return async (editionId: string, actorId: string) => {
          const r = await (orig as CatalogApi["publishEdition"]).call(target, editionId, actorId);
          await events.emit("edition.published", { editionId, programSlug: await slugOf(editionId), actorId });
          return r;
        };
      }
      if (prop === "upsertEdition" && typeof orig === "function") {
        return async (edition: Parameters<CatalogApi["upsertEdition"]>[0], actorId: string) => {
          const r = await (orig as CatalogApi["upsertEdition"]).call(target, edition, actorId);
          await events.emit("edition.changed", { editionId: edition.id, programSlug: await slugOf(edition.id), actorId });
          return r;
        };
      }
      return typeof orig === "function" ? (orig as (...a: unknown[]) => unknown).bind(target) : orig;
    },
  });
}

export async function createContainer(opts: ContainerOptions = {}): Promise<Container> {
  const env = opts.env ?? process.env;
  const modes = resolveModes(env);
  const loaders = { ...defaultLoaders, ...opts.loaders } as Loaders;
  const ns = { ...namespaces, ...opts.namespaces } as Record<ModuleName, Namespace>;
  const events = createEventBus((name, err) => logger.error("composition.event_handler_failed", { handler: name, err }));
  const db = opts.db ?? createDb(env);
  const now = opts.now ?? (() => new Date(env.MODULE_FAKE_NOW ?? Date.now()));
  const wiring: WiringStep[] = [];
  const step = (s: WiringStep) => { wiring.push(s); };

  // 1) Resolve every module (fake or real). A throwing real factory is a start-up failure, not a silent fake.
  // A real module that exports `configure<Name>(deps)` cannot be created before it is configured (it needs deps.db), so it is
  // resolved lazily on first use and forced right after its configure step below (a failure is still a start-up failure).
  const resolved = {} as Record<ModuleName, unknown>;
  const forceResolve: Partial<Record<ModuleName, () => void>> = {};
  for (const name of MODULE_NAMES) {
    try {
      if (modes[name] === "real" && typeof ns[name][`configure${pascal(name)}`] === "function") {
        let inst: object | undefined;
        const get = () => (inst ??= loaders[name]() as object);
        forceResolve[name] = () => { try { get(); } catch (e) { throw new Error(`Module "${name}" is real but could not be created: ${e instanceof Error ? e.message : "error"}`); } };
        resolved[name] = new Proxy({}, {
          get: (_t, prop) => { const t = get() as Record<PropertyKey, unknown>; const v = t[prop]; return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v; },
          has: (_t, prop) => prop in get(),
          ownKeys: () => Reflect.ownKeys(get()),
          getOwnPropertyDescriptor: (_t, prop) => { const d = Reflect.getOwnPropertyDescriptor(get(), prop); return d ? { ...d, configurable: true } : undefined; },
        });
        step({ step: `resolve:${name}`, status: "wired", detail: "real (after configure)" });
        continue;
      }
      resolved[name] = loaders[name]();
      step({ step: `resolve:${name}`, status: "wired", detail: modes[name] });
    } catch (e) {
      step({ step: `resolve:${name}`, status: "failed", detail: e instanceof Error ? e.message.slice(0, 200) : "error" });
      if (modes[name] === "real") throw new Error(`Module "${name}" is real but could not be created: ${e instanceof Error ? e.message : "error"}`);
      throw e;
    }
  }
  const apis = resolved as unknown as ModuleApis;
  apis.catalog = withCatalogEvents(apis.catalog, events);
  const unsubscribe = wireCatalogRevalidation(events, opts.revalidate);
  step({ step: "events:edition.published->revalidateCatalog", status: "wired" });

  // 2) Persistence + adapters.
  const anyReal = MODULE_NAMES.some((n) => modes[n] === "real");
  const dbClient = anyReal && db.mode === "prisma" ? await db.client() : null;
  setRateLimitDb(async () => dbClient as never); // shared limits across instances once a database is wired (memory otherwise)
  step({ step: "db", status: db.mode === "prisma" ? "wired" : "skipped", detail: db.mode === "prisma" ? `prisma, schema ${db.schema}` : "DATABASE_URL unset: in-memory repositories" });

  const deps: ModuleDeps = {
    db: dbClient, dbMode: db.mode, apis,
    aiRun: ((task, input, ctx) => apis.ai.run(task, input, ctx)) as ModuleDeps["aiRun"],
    mailer: opts.mailer ?? defaultMailer(env), sms: opts.sms ?? defaultSms(env), events, now,
  };

  // 3) Per-module `configure<Name>(deps)` in dependency order (real modules only: fakes are self-contained).
  const memoryBacked: ModuleName[] = [];
  for (const name of MODULE_ORDER) {
    if (modes[name] === "fake") { step({ step: `configure:${name}`, status: "skipped", detail: "fake" }); continue; }
    const fn = ns[name][`configure${pascal(name)}`];
    if (typeof fn === "function") {
      try { await (fn as (d: ModuleDeps) => unknown)(deps); forceResolve[name]?.(); step({ step: `configure:${name}`, status: "wired" }); }
      catch (e) { step({ step: `configure:${name}`, status: "failed", detail: e instanceof Error ? e.message.slice(0, 200) : "error" }); throw e; }
    } else {
      step({ step: `configure:${name}`, status: "unavailable", detail: `module exports no configure${pascal(name)}(deps); assumed in-memory` });
      memoryBacked.push(name);
    }
  }

  // 4) Cross-module registrations that need only public APIs.
  const accounts = apis.accounts as unknown as Record<string, unknown>;
  const call = <T extends unknown[]>(owner: Record<string, unknown>, method: string, label: string, ...args: T) => {
    const f = owner[method];
    if (typeof f !== "function") { step({ step: label, status: "unavailable", detail: `${method} not exposed` }); return; }
    (f as (...a: T) => unknown).apply(owner, args);
    step({ step: label, status: "wired" });
  };
  if (modes.admin === "real" && modes.accounts === "real") {
    const admin = apis.admin;
    call(accounts, "setPermissionChecker", "accounts<-admin.can", (actor: Parameters<typeof admin.can>[0], perm: Parameters<typeof admin.can>[1]) => admin.can(actor, perm));
    call(accounts, "setAuditWriter", "accounts<-admin.audit.record", (e: Parameters<typeof admin.audit.record>[0]) => admin.audit.record(e));
  } else step({ step: "accounts<-admin", status: "skipped", detail: "admin or accounts is fake" });
  for (const name of ["chat", "billing", "documents", "guides", "catalog"] as const) {
    if (modes[name] !== "real" || modes.accounts !== "real") continue;
    const get = ns[name].getDataParticipant;
    if (typeof get === "function") call(accounts, "registerParticipant", `accounts<-${name}.participant`, (get as () => unknown)());
    else step({ step: `accounts<-${name}.participant`, status: "unavailable", detail: "getDataParticipant not exported" });
  }

  const container: Container = {
    appEnv: appEnv(env), modes, db, events, apis, wiring, memoryBacked, deps,
    hooks: { billing: ns.billing as ModuleHooks, notifications: ns.notifications as ModuleHooks },
    problems: () => productionProblems({ env, modes, memoryBacked }),
    async dispose() { unsubscribe(); await db.close(); },
  };
  if (!opts.skipGuard) assertProductionReady({ env, modes, memoryBacked });
  return container;
}

// ---- process-wide singleton ----
const g = globalThis as unknown as { __uniplanrContainer?: Promise<Container> };

/** The app's one container. Throws CompositionError in production when a module is fake (see config.ts). */
export function getContainer(): Promise<Container> {
  return (g.__uniplanrContainer ??= createContainer().catch((e) => { g.__uniplanrContainer = undefined; throw e; }));
}
export async function resetContainer(): Promise<void> {
  const c = g.__uniplanrContainer; g.__uniplanrContainer = undefined;
  if (c) await (await c.catch(() => null))?.dispose();
}
export { isBuildPhase };
