/** Canonical origin. Read directly (not via src/env.ts) so public pages build without secrets. */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "https://uniplanr.com").replace(/\/$/, "");
}
export const absUrl = (path: string): string => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
export const SITE_NAME = "Uniplanr";
