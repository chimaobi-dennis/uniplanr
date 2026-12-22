"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { AppError } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { runForm } from "../catalog/_lib/run";
import { getContentStore } from "@/modules/catalog";
import { getStore, type BlogPost } from "../catalog/_lib/store";
import { postChecks } from "../catalog/_lib/content";

const reason = z.string().optional();
const Save = z.object({ id: z.string(), slug: z.string(), title: z.string().min(1), body: z.string(), category: z.string().default("general"), imageUrl: z.string().optional(), publishAt: z.string().optional(), reason });
const saveAct = adminAction(P.contentEdit, { schema: Save, resource: (i) => ({ type: "post", id: i.id }) }, async (ctx, i) => {
  const prev = await getContentStore().getPost(i.id);
  if (prev?.status === "published") throw new AppError("conflict", "Published posts are edited via a new draft.");
  const post: BlogPost = { id: i.id, slug: i.slug, title: i.title, body: i.body, category: i.category, imageUrl: i.imageUrl || undefined, status: "draft", publishAt: i.publishAt ? new Date(i.publishAt).toISOString() : undefined, checks: [] };
  post.checks = postChecks(post);
  await getContentStore().savePost(post);
  await ctx.write(prev ? "post.update" : "post.create", { type: "post", id: i.id }, { before: prev, after: post }, i.reason);
  return post;
});
export async function savePost(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveAct, fd, `/admin/content?post=${fd.get("id")}`); }

const Pub = z.object({ id: z.string(), reason });
const pubAct = adminAction(P.contentPublish, { schema: Pub, resource: (i) => ({ type: "post", id: i.id }) }, async (ctx, i) => {
  const p = await getContentStore().getPost(i.id);
  if (!p) throw new AppError("not_found", "Post not found");
  const checks = postChecks(p);
  if (checks.length) throw new AppError("validation_failed", checks.join("; "));
  const next: BlogPost = { ...p, status: p.publishAt && new Date(p.publishAt) > new Date() ? "scheduled" : "published", checks: [] };
  await getContentStore().savePost(next);
  await ctx.write("post.publish", { type: "post", id: i.id }, { after: { status: next.status } }, i.reason);
  return next;
});
export async function publishPost(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(pubAct, fd, "/admin/content"); }

const Doc = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/), label: z.string().min(1), wordLimit: z.coerce.number().int().optional(), pageLimit: z.coerce.number().int().optional(), aiAssistance: z.enum(["allowed", "forbidden", "unspecified"]), template: z.string().optional(), reason });
const docAct = adminAction(P.contentEdit, { schema: Doc, resource: (i) => ({ type: "document_type", id: i.key }) }, async (ctx, i) => {
  const row = { key: i.key, label: i.label, wordLimit: i.wordLimit || undefined, pageLimit: i.pageLimit || undefined, aiAssistance: i.aiAssistance, template: i.template || undefined };
  const prev = (await getContentStore().listDocumentTypes()).find((d) => d.key === i.key);
  await getContentStore().saveDocumentType(row);
  await ctx.write("document_type.save", { type: "document_type", id: i.key }, { before: prev, after: row }, i.reason);
  return row;
});
export async function saveDocumentType(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(docAct, fd, "/admin/content/document-types"); }

const Tpl = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/), title: z.string().min(1), documentType: z.string(), body: z.string().min(1), reason });
const tplAct = adminAction(P.contentEdit, { schema: Tpl, resource: (i) => ({ type: "writing_template", id: i.key }) }, async (ctx, i) => {
  const prev = (await getContentStore().listWritingTemplates()).find((t) => t.key === i.key);
  const row = { key: i.key, title: i.title, body: i.body, documentType: i.documentType };
  await getContentStore().saveWritingTemplate(row); // rejects an unknown document type
  await ctx.write("writing_template.save", { type: "writing_template", id: i.key }, { before: prev, after: row }, i.reason);
  return row;
});
export async function saveWritingTemplate(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(tplAct, fd, "/admin/content/document-types"); }
