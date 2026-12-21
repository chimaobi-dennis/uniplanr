import bcrypt from "bcryptjs";
import { AppError } from "@/contracts";

export const MIN_PASSWORD_LENGTH = 8;

export function assertPasswordPolicy(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError("validation_failed", `Password must be at least ${MIN_PASSWORD_LENGTH} characters`, { details: { field: "password" } });
  }
  if (password.length > 128) throw new AppError("validation_failed", "Password is too long", { details: { field: "password" } });
}

export async function hashPassword(password: string): Promise<string> {
  assertPasswordPolicy(password);
  return bcrypt.hash(password, 12);
}
/** For re-hashing a legacy password that predates the 8-character minimum. Never use for new passwords. */
export const hashPasswordUnchecked = (password: string): Promise<string> => bcrypt.hash(password, 12);
export const needsRehash = (hash: string): boolean => hash.startsWith("$2y$") || hash.startsWith("$2a$");

/** Legacy (PHP/Laravel) hashes start with `$2y$`; bcryptjs understands `$2a$/$2b$`, and `$2y$` is byte-identical to `$2b$`. */
export function normaliseBcrypt(hash: string): string {
  return hash.startsWith("$2y$") ? `$2b$${hash.slice(4)}` : hash;
}

export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) return false;
  try {
    return await bcrypt.compare(password, normaliseBcrypt(hash));
  } catch {
    return false;
  }
}

/** Dummy compare so unknown emails cost the same time as wrong passwords (no account enumeration by timing). */
export const DUMMY_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO5dQ4yq0fUrPpg0e1c7oDuQvZBbCjjXe";
