import { createHash } from "node:crypto";
import { decrypt, encrypt, parseEnvelope, serializeEnvelope, type Keyring } from "@/lib/crypto";
import { createAnthropicAdapter, createOpenRouterAdapter } from "./adapters/ai-sdk";
import type { AdapterResolver, ProviderAdapter } from "./adapters/types";
import type { AiRegistryRepository } from "./registry/repository";
import type { ProviderRecord } from "./types";

const ctx = (providerId: string) => `ai.provider:${providerId}`;

/** Encrypt a pasted key for storage (write-only). Returns the stored form; the plaintext is not kept. */
export function sealProviderKey(providerId: string, plaintext: string, ring: Keyring) {
  const env = encrypt(plaintext, ctx(providerId), ring);
  return { ciphertext: serializeEnvelope(env), keyId: env.kid };
}

/**
 * Production adapter resolver. Key precedence: the env var NAMED by the provider record, else the encrypted key stored
 * in the registry (needs the keyring). Keys are never logged or returned; adapters are cached by a key fingerprint.
 */
export function createAdapterResolver(opts: {
  repo: AiRegistryRepository;
  env?: Record<string, string | undefined>;
  keyring?: () => Keyring | null;
}): AdapterResolver & { invalidate(providerId?: string): void } {
  const env = opts.env ?? process.env;
  const cache = new Map<string, { fp: string; adapter: ProviderAdapter }>();
  const resolve = async (p: ProviderRecord): Promise<ProviderAdapter | null> => {
    if (p.kind === "fake") return null;
    let key: string | undefined = p.keyEnvName ? env[p.keyEnvName] || undefined : undefined;
    if (!key) {
      const stored = await opts.repo.getProviderCredential(p.id);
      const ring = opts.keyring?.() ?? null;
      if (stored && ring) {
        try { key = decrypt(parseEnvelope(stored.ciphertext), ctx(p.id), ring); } catch { key = undefined; } // never surface key material in errors
      }
    }
    if (!key) return null;
    const fp = createHash("sha256").update(key).digest("hex").slice(0, 16);
    const hit = cache.get(p.id);
    if (hit && hit.fp === fp) return hit.adapter;
    const adapter = p.kind === "anthropic" ? createAnthropicAdapter(key) : createOpenRouterAdapter(key);
    cache.set(p.id, { fp, adapter });
    return adapter;
  };
  return Object.assign(resolve, { invalidate: (id?: string) => (id ? void cache.delete(id) : cache.clear()) });
}
