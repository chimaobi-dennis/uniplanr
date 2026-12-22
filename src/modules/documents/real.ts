import { warnStartup } from "@/lib/warnings";
import type { DocumentsApi } from "./api";
import type { DocumentsDeps, ScholarshipPort, ObjectStorage, VirusScanner, AdvisorPort } from "./ports";
import { createDocumentsService } from "./service";
import { randomUUID } from "node:crypto";
import { createMemoryRepo, type DocumentsRepo } from "./repo";
import { createPrismaRepo } from "./prisma-repo";
import { createSupabaseStorage } from "./supabase-storage";
import { DOCUMENT_TASK_HANDLERS } from "./prompts";
import { MemoryStorage, cleanScanner } from "./testkit";
import { getAccounts } from "../accounts";
import { getAdmin } from "../admin";
import { getAi } from "../ai";
import { getBilling } from "../billing";
import { getCatalog } from "../catalog";
import { getGuides } from "../guides";
import { getKnowledge } from "../knowledge";
import { getMatching } from "../matching";

/**
 * Infrastructure the app wires at startup (Prisma repo, encrypted object storage, scanner, scholarship reader, advisor lookup).
 * In production these are REQUIRED; outside production the in-memory defaults make `MODULE_DOCUMENTS=real` usable for local runs.
 */
export interface DocumentsInfra {
  repo: DocumentsRepo; storage: ObjectStorage; scanner: VirusScanner; scholarships: ScholarshipPort; advisors: AdvisorPort;
  guides?: DocumentsDeps["guides"]; audit?: DocumentsDeps["audit"];
}
let infra: Partial<DocumentsInfra> & { newId?: (prefix: string) => string } = {};
let instance: DocumentsApi | undefined;

/** Structural subset of the composition root's ModuleDeps (src/server/ports.ts); documents never imports src/server. */
export interface DocumentsModuleDeps { db: unknown | null; dbMode?: string; aiRun?: unknown; now?: () => Date }

/**
 * Called by the composition root with ModuleDeps (also accepts a plain `Partial<DocumentsInfra>` such as `{ audit }`).
 * With a Prisma client: Prisma repo + UUID ids. Storage is Supabase Storage when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * are set in the environment (read here, never stored in files), else the in-memory fake outside production.
 */
export function configureDocuments(arg: Partial<DocumentsInfra> | DocumentsModuleDeps = {}) {
  const isDeps = "db" in arg;
  const patch: Partial<DocumentsInfra> & { newId?: (prefix: string) => string } = {};
  if (isDeps) {
    if (arg.db) { patch.repo = createPrismaRepo(arg.db as never); patch.newId = () => randomUUID(); }
    const url = process.env.SUPABASE_URL; const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && key) patch.storage = createSupabaseStorage({ url, serviceRoleKey: key, bucket: process.env.DOCUMENTS_BUCKET || "documents" });
  } else Object.assign(patch, arg);
  infra = { ...infra, ...patch }; instance = undefined;
}

/** Register WS-M prompts with the AI gateway when it exposes `registerHandler` (WS-N). Safe to call more than once. */
export function registerDocumentAiHandlers(ai: unknown = getAi()) {
  const reg = (ai as { registerHandler?: (k: string, h: unknown) => void }).registerHandler;
  if (typeof reg !== "function") return;
  for (const [key, handler] of Object.entries(DOCUMENT_TASK_HANDLERS)) reg.call(ai, key, handler);
}

export function createDocumentsReal(): DocumentsApi {
  if (instance) return instance;
  const prod = process.env.NODE_ENV === "production";
  const need = <K extends keyof DocumentsInfra>(k: K, fallback: NonNullable<DocumentsInfra[K]>): NonNullable<DocumentsInfra[K]> => {
    const v = infra[k]; if (v) return v as NonNullable<DocumentsInfra[K]>;
    // Optional secrets: run reduced and say so loudly (health = degraded) instead of refusing to start. Never falls back to the fake module.
    if (prod && k === "storage") warnStartup("documents: file storage is in memory (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY): uploads are lost on restart");
    else if (prod && k === "scanner") warnStartup("documents: no virus scanner configured: uploads are not scanned");
    else if (prod) throw new Error(`documents: ${String(k)} is not configured (call configureDocuments at startup)`);
    return fallback;
  };
  registerDocumentAiHandlers();
  const asActor = (userId: string) => ({ userId, anonymousId: null, roles: ["student"] }) as never;
  const deps: DocumentsDeps = {
    repo: need("repo", createMemoryRepo()), storage: need("storage", new MemoryStorage()), scanner: need("scanner", cleanScanner),
    scholarships: infra.scholarships ?? {
      async getScholarshipEdition(id) {
        const r = await getCatalog().getScholarshipEdition(id);
        return r ? { scholarship: r.scholarship, edition: r.edition, funderMission: r.scholarship.funderMission } : null;
      },
    },
    // isAssigned(studentId, advisorId) is exported by WS-J1's admin module (claude/admin-core-72acf6); duck-typed until merged.
    advisors: infra.advisors ?? {
      async isAssigned(studentId, advisorId) {
        const a = getAdmin() as unknown as { isAssigned?: (s: string, a: string) => Promise<boolean> };
        return (await a.isAssigned?.(studentId, advisorId)) ?? false;
      },
    },
    guides: infra.guides ?? {
      async markDocumentReady(userId, target, docType) {
        const g = getGuides() as unknown as { markDocumentReady?: (u: string, t: unknown, d: string) => Promise<unknown> };
        await g.markDocumentReady?.(userId, target, docType);
      },
    },
    audit: infra.audit,
    ...(infra.newId ? { newId: infra.newId } : {}),
    catalog: {
      async getEdition(id) { return getCatalog().getEdition(id); },
      async listKnownNames() {
        const page = await getCatalog().searchEditions({}, { limit: 200 });
        return { universities: [...new Set(page.items.map((v) => v.university.name))], programmes: [...new Set(page.items.map((v) => v.program.name))] };
      },
    },
    profiles: { async getProfile(u) { return getAccounts().getProfile(asActor(u)); }, async updateProfile(u, patch) { return getAccounts().updateProfile(asActor(u), patch); } },
    matching: {
      async fitReasons(u, editionId) {
        const profile = await getAccounts().getProfile(asActor(u));
        if (!profile) return [];
        const results = await getMatching().matchPrograms(profile, {});
        return results.find((r) => r.programEditionId === editionId)?.fitReasons.map((f) => f.text) ?? [];
      },
    },
    knowledge: { async search(q, limit) { return getKnowledge().searchKnowledge(q, { limit }); } },
    billing: { getEntitlements: (u) => getBilling().getEntitlements(u), consumeDocumentSlot: (i) => getBilling().consumeDocumentSlot(i), checkBudget: (u, e) => getBilling().checkBudget(u, e) },
    ai: { run: (task, input, ctx) => getAi().run(task, input, ctx) as never },
  };
  instance = createDocumentsService(deps);
  return instance;
}
