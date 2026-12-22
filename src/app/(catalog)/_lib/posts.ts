import { getStore, type BlogPost } from "@/app/(admin)/admin/catalog/_lib/store";

/** Posts visible on the public site: published, or scheduled with a past publish time. Newest first. */
export function listPublicPosts(now: Date = new Date()): BlogPost[] {
  return [...getStore().posts.values()]
    .filter((p) => p.status === "published" || (p.status === "scheduled" && !!p.publishAt && new Date(p.publishAt) <= now))
    .sort((a, b) => (b.publishAt ?? "").localeCompare(a.publishAt ?? ""));
}
export function getPublicPost(slug: string, now: Date = new Date()): BlogPost | null {
  return listPublicPosts(now).find((p) => p.slug === slug) ?? null;
}
