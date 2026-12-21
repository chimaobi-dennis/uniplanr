import { cookies, headers } from "next/headers";
import type { RequestContext } from "./context";

/** Server-only. Cookies are httpOnly, SameSite=Lax, Secure in production. Setting cookies works in Server Actions and Route Handlers. */
export function createNextContext(): RequestContext {
  return {
    async get(name) { return (await cookies()).get(name)?.value; },
    async set(name, value, opts) {
      (await cookies()).set(name, value, {
        httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: opts.maxAgeSeconds,
      });
    },
    async delete(name) { (await cookies()).delete(name); },
    async ip() { return (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim(); },
  };
}
