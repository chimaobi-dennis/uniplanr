import { getContentStore, type BlogPost } from "@/modules/catalog";

/** Posts visible on the public site: published, or scheduled with a past publish time. Newest first. */
export async function listPublicPosts(now: Date = new Date()): Promise<BlogPost[]> {
  return (await getContentStore().listPosts())
    .filter((p) => p.status === "published" || (p.status === "scheduled" && !!p.publishAt && new Date(p.publishAt) <= now))
    .sort((a, b) => (b.publishAt ?? "").localeCompare(a.publishAt ?? ""));
}
export async function getPublicPost(slug: string, now: Date = new Date()): Promise<BlogPost | null> {
  return (await listPublicPosts(now)).find((p) => p.slug === slug) ?? null;
}
