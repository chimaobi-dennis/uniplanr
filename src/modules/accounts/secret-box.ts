import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Encrypts small secrets (TOTP seeds) at rest. AAD binds the blob to its record so blobs cannot be swapped between users. */
export interface SecretBox {
  readonly keyId: string;
  seal(plaintext: string, context: string): Uint8Array;
  open(blob: Uint8Array, context: string): string;
}

/**
 * AES-256-GCM with a 32-byte key (base64). Layout: iv(12) | tag(16) | ciphertext.
 * TODO(WS-L merge): replace with src/lib/crypto envelope encryption (`encrypt(plaintext, context, keyring)`), same `context` string `totp:${userId}`.
 */
export function createAesSecretBox(keyBase64: string, keyId = "accounts-v1"): SecretBox {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) throw new Error("CRYPTO_MASTER_KEY must decode to 32 bytes");
  return {
    keyId,
    seal(plaintext, context) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.from(context));
      const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
      return new Uint8Array(Buffer.concat([iv, c.getAuthTag(), ct]));
    },
    open(blob, context) {
      const b = Buffer.from(blob);
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAAD(Buffer.from(context));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    },
  };
}

/** Fails closed: no key configured means 2FA secrets cannot be stored. */
export const noSecretBox: SecretBox = {
  keyId: "none",
  seal() { throw new Error("CRYPTO_MASTER_KEY is not configured: cannot store two-factor secrets"); },
  open() { throw new Error("CRYPTO_MASTER_KEY is not configured"); },
};
