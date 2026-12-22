import { z } from "zod";
import { RoleSchema } from "@/contracts";
import { hashPassword } from "./password";
import { getMailers, realStore } from "./real";
import { newId } from "./tokens";
import type { Mailer } from "./types";

type Outbox = Mailer & { outbox: unknown[] };

/** Null unless E2E_AUTH is on and this is not production, so the route cannot leak tokens anywhere real. */
export function e2eOutbox(): { list(): unknown[]; clear(): void } | null {
  if (!["1", "true"].includes(process.env.E2E_AUTH ?? "") || process.env.NODE_ENV === "production") return null;
  const m = getMailers().mailer as Outbox;
  if (!Array.isArray(m.outbox)) return null;
  return { list: () => [...m.outbox], clear: () => { m.outbox.length = 0; } };
}

const gateOpen = () => ["1", "true"].includes(process.env.E2E_AUTH ?? "") && process.env.NODE_ENV !== "production";

export const SeedUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).optional(),
  /** A ready-made hash, e.g. a legacy `$2y$` bcrypt string, stored as is. */
  legacyHash: z.string().regex(/^\$2[aby]\$\d{2}\$.{53}$/).optional(),
  roles: z.array(RoleSchema).default(["student"]),
  name: z.string().optional(),
  verified: z.boolean().default(true),
  /** Base32 TOTP secret; when set, 2FA is already enabled for the user. */
  twoFactorSecret: z.string().regex(/^[A-Z2-7]+$/).optional(),
});

/** E2E only: creates (or replaces) a user so journeys such as legacy login can start from a known account. Null when the gate is closed. */
export async function e2eSeedUser(input: unknown): Promise<{ id: string; email: string } | null> {
  if (!gateOpen()) return null;
  const v = SeedUserSchema.parse(input);
  const store = realStore();
  const email = v.email.toLowerCase();
  const existing = await store.users.byEmail(email);
  const id = existing?.id ?? newId("usr");
  const now = new Date().toISOString();
  await store.users.save({
    id, email, emailVerifiedAt: v.verified ? now : null, name: v.name ?? null,
    passwordHash: v.legacyHash ?? (v.password ? await hashPassword(v.password) : null), status: "active",
    roles: [...new Set(["student", ...v.roles])] as typeof v.roles, twoFactorSecret: v.twoFactorSecret ?? null,
    twoFactorEnabledAt: v.twoFactorSecret ? now : null, lastLoginAt: null, createdAt: existing?.createdAt ?? now,
  });
  return { id, email };
}
