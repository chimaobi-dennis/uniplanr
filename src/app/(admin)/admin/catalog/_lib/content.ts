import type { BlogPost } from "./store";

/** Required checks before a post can go live. */
export function postChecks(p: Pick<BlogPost, "title" | "body" | "slug" | "imageUrl">): string[] {
  const out: string[] = [];
  if (p.title.length < 10 || p.title.length > 70) out.push("Title should be 10-70 characters");
  if (p.body.split(/\s+/).filter(Boolean).length < 150) out.push("Body under 150 words");
  if (!p.imageUrl) out.push("Cover image missing");
  if (!/^[a-z0-9-]+$/.test(p.slug)) out.push("Slug must be lowercase letters, numbers, hyphens");
  return out;
}
