import { mailers } from "./real";
import type { Mailer } from "./types";

type Outbox = Mailer & { outbox: unknown[] };

/** Null unless E2E_AUTH is on and this is not production, so the route cannot leak tokens anywhere real. */
export function e2eOutbox(): { list(): unknown[]; clear(): void } | null {
  if (!["1", "true"].includes(process.env.E2E_AUTH ?? "") || process.env.NODE_ENV === "production") return null;
  const m = mailers.mailer as Outbox;
  if (!Array.isArray(m.outbox)) return null;
  return { list: () => [...m.outbox], clear: () => { m.outbox.length = 0; } };
}
