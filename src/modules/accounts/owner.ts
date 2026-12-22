import { hashPassword } from "./password";
import type { AccountsStore } from "./store";
import { newId } from "./tokens";

export interface SeedOwnerInput {
  email: string;
  /** Plain password, hashed here. Needed when creating the account; ignored for an existing one unless `resetPassword`. */
  password?: string;
  name?: string;
  /** Replace the password of an existing account (recovery). Default false. */
  resetPassword?: boolean;
}

/**
 * Creates the first owner, or promotes/repairs an existing account. Idempotent. The owner signs in with email + password and is then
 * walked through TOTP setup (staff roles require 2FA). Audit row has no password or secret in it.
 * Not reachable from any route: run it from the CLI (`cli/seed-owner.ts`) or a deploy script.
 */
export async function seedOwner(store: AccountsStore, input: SeedOwnerInput): Promise<{ id: string; email: string; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("seedOwner: invalid email");
  const now = new Date().toISOString();
  const existing = await store.users.byEmail(email);
  if (!existing && (!input.password || input.password.length < 8)) throw new Error("seedOwner: password of at least 8 characters is required to create the owner");
  const hash = input.password && (!existing || input.resetPassword || !existing.passwordHash) ? await hashPassword(input.password) : null;
  const id = existing?.id ?? newId("usr");
  await store.users.save({
    id, email, name: input.name ?? existing?.name ?? null,
    passwordHash: hash ?? existing?.passwordHash ?? null,
    emailVerifiedAt: existing?.emailVerifiedAt ?? now, status: "active",
    roles: [...new Set([...(existing?.roles ?? []), "student" as const, "owner" as const])],
    twoFactorSecret: existing?.twoFactorSecret ?? null, twoFactorEnabledAt: existing?.twoFactorEnabledAt ?? null,
    lastLoginAt: existing?.lastLoginAt ?? null, createdAt: existing?.createdAt ?? now,
  });
  await store.audit.append({ id: newId("aud"), actorId: null, action: existing ? "owner.promoted" : "owner.created", target: { type: "user", id }, at: now });
  return { id, email, created: !existing };
}
