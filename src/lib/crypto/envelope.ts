import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Envelope encryption: every record gets its own random 256-bit data key
 * (DEK). The DEK encrypts the payload with AES-256-GCM; the DEK itself is
 * wrapped with a master key (KEK) identified by a key id, so the master key
 * can be rotated by re-wrapping DEKs without touching the payload.
 * `context` (for example "provider:stripe") is bound as additional
 * authenticated data on both layers: a ciphertext moved to another record,
 * or altered anywhere, fails to decrypt.
 */

export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CryptoError";
  }
}

export interface Keyring {
  currentKeyId: string;
  keys: Readonly<Record<string, Buffer>>;
}

interface Sealed {
  iv: string;
  ct: string;
  tag: string;
}

export interface Envelope {
  v: 1;
  /** Master key id that wrapped the data key. */
  kid: string;
  /** Data key wrapped by the master key. */
  wk: Sealed;
  /** Payload sealed by the data key. */
  data: Sealed;
}

const b64 = (b: Buffer) => b.toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64");

function seal(key: Buffer, plaintext: Buffer, aad: Buffer): Sealed {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(aad);
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return { iv: b64(iv), ct: b64(ct), tag: b64(c.getAuthTag()) };
}

function open(key: Buffer, s: Sealed, aad: Buffer): Buffer {
  try {
    const d = createDecipheriv("aes-256-gcm", key, unb64(s.iv));
    d.setAAD(aad);
    d.setAuthTag(unb64(s.tag));
    return Buffer.concat([d.update(unb64(s.ct)), d.final()]);
  } catch {
    throw new CryptoError("Decryption failed (wrong key, wrong context or tampered data)");
  }
}

const aadFor = (layer: "wk" | "data", kid: string, context: string) =>
  Buffer.from(`uniplanr/v1/${layer}/${kid}/${context}`, "utf8");

function masterKey(ring: Keyring, kid: string): Buffer {
  const k = ring.keys[kid];
  if (!k) throw new CryptoError(`Unknown master key id "${kid}"`);
  if (k.length !== 32) throw new CryptoError(`Master key "${kid}" must be 32 bytes`);
  return k;
}

export function encrypt(plaintext: string, context: string, ring: Keyring): Envelope {
  const kid = ring.currentKeyId;
  const kek = masterKey(ring, kid);
  const dek = randomBytes(32);
  // The data layer's AAD does not include kid so re-wrapping keeps the payload valid.
  const data = seal(dek, Buffer.from(plaintext, "utf8"), aadFor("data", "-", context));
  const wk = seal(kek, dek, aadFor("wk", kid, context));
  return { v: 1, kid, wk, data };
}

export function decrypt(env: Envelope, context: string, ring: Keyring): string {
  if (env.v !== 1) throw new CryptoError("Unsupported envelope version");
  const dek = open(masterKey(ring, env.kid), env.wk, aadFor("wk", env.kid, context));
  return open(dek, env.data, aadFor("data", "-", context)).toString("utf8");
}

/** Rotation: re-wrap the data key under the current master key; payload untouched. */
export function rewrap(env: Envelope, context: string, ring: Keyring): Envelope {
  if (env.kid === ring.currentKeyId) return env;
  const dek = open(masterKey(ring, env.kid), env.wk, aadFor("wk", env.kid, context));
  const kid = ring.currentKeyId;
  return { ...env, kid, wk: seal(masterKey(ring, kid), dek, aadFor("wk", kid, context)) };
}

export const serializeEnvelope = (e: Envelope): string => JSON.stringify(e);

export function parseEnvelope(s: string): Envelope {
  try {
    const e = JSON.parse(s) as Envelope;
    if (e?.v !== 1 || !e.kid || !e.wk || !e.data) throw new Error("shape");
    return e;
  } catch {
    throw new CryptoError("Malformed envelope");
  }
}

/**
 * Keyring from env. UNIPLANR_MASTER_KEYS="id1:<base64 32B>,id2:<base64 32B>",
 * UNIPLANR_MASTER_KEY_ID selects the current id (default: first listed).
 */
export function keyringFromEnv(env: Record<string, string | undefined> = process.env): Keyring {
  const raw = env.UNIPLANR_MASTER_KEYS;
  if (!raw) {
    // One master key for the whole app (decision: no second key variable): CRYPTO_MASTER_KEY, a base64 32-byte key.
    const single = env.CRYPTO_MASTER_KEY?.trim();
    if (!single) throw new CryptoError("CRYPTO_MASTER_KEY is not set");
    const key = unb64(single);
    if (key.length !== 32) throw new CryptoError("CRYPTO_MASTER_KEY must be 32 bytes (base64)");
    return { currentKeyId: "master-1", keys: { "master-1": key } };
  }
  const keys: Record<string, Buffer> = {};
  let first = "";
  for (const part of raw.split(",")) {
    const i = part.indexOf(":");
    if (i < 1) throw new CryptoError("Malformed UNIPLANR_MASTER_KEYS");
    const id = part.slice(0, i).trim();
    const key = unb64(part.slice(i + 1).trim());
    if (key.length !== 32) throw new CryptoError(`Master key "${id}" must be 32 bytes`);
    keys[id] = key;
    first ||= id;
  }
  const currentKeyId = env.UNIPLANR_MASTER_KEY_ID?.trim() || first;
  if (!keys[currentKeyId]) throw new CryptoError("Current master key id not in keyring");
  return { currentKeyId, keys };
}

export function generateMasterKey(): string {
  return b64(randomBytes(32));
}

export function testKeyring(ids: string[] = ["k1"]): Keyring {
  const keys: Record<string, Buffer> = {};
  for (const id of ids) keys[id] = randomBytes(32);
  return { currentKeyId: ids[ids.length - 1], keys };
}
