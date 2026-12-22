import { absUrl } from "../_lib/site";

// A Route Handler rather than robots.ts: the robots metadata file is only recognised at the app root,
// which WS-C owns. Same output.
export function GET() {
  const body = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin",
    "Disallow: /go/",
    "Disallow: /account",
    "",
    `Sitemap: ${absUrl("/sitemap.xml")}`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, s-maxage=3600" } });
}
