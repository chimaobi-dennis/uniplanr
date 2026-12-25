import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Playwright drives the dev server at http://127.0.0.1 (tests/e2e); without this dev blocks its HMR socket and pages never hydrate.
  allowedDevOrigins: ["127.0.0.1"],
  // Document uploads go through a server action. The default body limit is 1 MB, which rejects most scans; Vercel caps a request at
  // 4.5 MB, so 4 MB of file plus form overhead is the most an inline upload can carry (see MAX_INLINE_UPLOAD_BYTES).
  experimental: { serverActions: { bodySizeLimit: "4500kb" } },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders({ dev: process.env.NODE_ENV !== "production" }) }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
