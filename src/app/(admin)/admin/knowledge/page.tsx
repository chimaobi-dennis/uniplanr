import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { listKnowledge } from "../catalog/_lib/repo";
import { knowledgeStale } from "../catalog/_lib/staleness";
import Link from "next/link";
import { Badge, PageHeader, Table, btnPrimary } from "../catalog/_components/ui";

export default async function KnowledgePage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage(P.knowledgeRead);
  const entries = await listKnowledge();
  const now = new Date();
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Knowledge base" sub="Chat cites published entries only, each with a source and a verified date." actions={<Link className={btnPrimary} href={`/admin/knowledge/${newId("kb")}`}>New entry</Link>} />
      <Table head={["Title", "Status", "Verified", "Source"]}>
        {entries.map((e) => (
          <tr key={e.id}><td className="px-2 py-2"><Link className="underline" href={`/admin/knowledge/${e.id}`}>{e.title}</Link></td>
            <td className="px-2 py-2"><Badge tone={e.status === "published" ? "good" : "warn"}>{e.status}</Badge> {knowledgeStale(e, now) && <Badge tone="bad">stale</Badge>}</td>
            <td className="px-2 py-2">{e.lastVerified?.slice(0, 10) ?? "never"}</td><td className="px-2 py-2">{e.sourceUrl ?? <Badge tone="bad">missing</Badge>}</td></tr>
        ))}
      </Table>
    </main>
  );
}
