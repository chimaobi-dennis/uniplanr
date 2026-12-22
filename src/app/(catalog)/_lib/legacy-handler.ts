import { NextResponse } from "next/server";
import { resolveLegacyUrl } from "./legacy-redirects";
import { resolveSlug } from "./data";

/** Shared GET handler for /pages/*, /blog/* and /forum/*: 301 to the new URL, or 404 for unknown legacy paths. */
export async function legacyRedirect(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const target = resolveLegacyUrl(url.pathname, url.searchParams);
  if (!target) return new NextResponse("Not found", { status: 404 });
  let to = target.to;
  if (target.lookup) {
    const slug = await resolveSlug(target.lookup);
    if (slug) to = `/programs/${slug}`;
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? url.origin;
  return NextResponse.redirect(new URL(to, origin), 301);
}
