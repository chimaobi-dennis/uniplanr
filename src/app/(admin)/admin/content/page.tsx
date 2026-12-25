import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { listPosts } from "../catalog/_lib/repo";
import { getContentStore } from "@/modules/catalog";
import { postChecks } from "../catalog/_lib/content";
import { publishPost, savePost } from "./actions";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Labeled, Notice, PageHeader, Table, btn, btnPrimary, inputCls, one, type SP } from "../../_ui";

export default async function ContentPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage(P.contentEdit);
  const q = await searchParams;
  const [posts, cur] = await Promise.all([listPosts(), getContentStore().getPost(one(q.post) ?? "")]);
  const id = cur?.id ?? `${newId("post")}`;
  const canPublish = ctx.actor.roles.some((r) => ["catalog_manager", "admin", "owner"].includes(r));
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Blog and guides" actions={<Link className={btn} href="/admin/content/document-types">Document types and writing templates</Link>} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Table head={["Title", "Category", "Status", "Checks"]}>
        {posts.map((p) => <tr key={p.id}><td className="px-2 py-2"><Link className="underline" href={`/admin/content?post=${p.id}`}>{p.title}</Link></td><td className="px-2 py-2">{p.category}</td><td className="px-2 py-2"><Badge tone={p.status === "published" ? "green" : "amber"}>{p.status}</Badge></td><td className="px-2 py-2">{postChecks(p).join("; ") || "ok"}</td></tr>)}
      </Table>
      <Card className="mb-4" title={cur ? "Edit draft" : "New post"}>
        <Form action={savePost} className="grid grid-cols-2 gap-3">
          <input type="hidden" name="id" value={id} />
          <Labeled label="Title"><input name="title" required defaultValue={cur?.title} className={inputCls} /></Labeled>
          <Labeled label="Slug"><input name="slug" required defaultValue={cur?.slug} className={inputCls} /></Labeled>
          <Labeled label="Category"><input name="category" defaultValue={cur?.category} className={inputCls} /></Labeled>
          <Labeled label="Cover image URL"><input name="imageUrl" defaultValue={cur?.imageUrl} className={inputCls} /></Labeled>
          <Labeled label="Scheduled publish"><input type="datetime-local" name="publishAt" defaultValue={cur?.publishAt?.slice(0, 16)} className={inputCls} /></Labeled>
          <Labeled label="Reason"><input name="reason" className={inputCls} /></Labeled>
          <div className="col-span-2"><Labeled label="Body (markdown)"><textarea name="body" rows={10} defaultValue={cur?.body} className={inputCls} /></Labeled></div>
          <SubmitButton className={btnPrimary}>Save draft</SubmitButton>
        </Form>
        {cur && canPublish && <Form action={publishPost} className="mt-3"><input type="hidden" name="id" value={cur.id} /><SubmitButton className={btn}>Publish / schedule (checks must pass)</SubmitButton></Form>}
      </Card>
    </div>
  );
}
