"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DocumentTarget } from "@/contracts";
import { Button } from "./ui";
import { startDocumentAction } from "../actions";

interface Props {
  target: DocumentTarget; docType: string; promptId?: string; existingProjectId: string | null; notice: string;
  aiPolicy: { level: string; note?: string; mustAcknowledge: boolean; aiBlocked: boolean };
  templates: { id: string; title: string; body: string }[];
}

export function StartForm({ target, docType, promptId, existingProjectId, aiPolicy, notice, templates }: Props) {
  const router = useRouter();
  const [ack, setAck] = useState(!aiPolicy.mustAcknowledge);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () => start(async () => {
    const r = await startDocumentAction(target, docType, { promptId, acknowledgedAiPolicy: ack });
    if (r.ok) router.push(`/documents/${r.data}`); else setError(r.error.message);
  });
  return (
    <div className="space-y-4">
      <section aria-labelledby="policy" className={`rounded-xl border p-4 ${aiPolicy.aiBlocked ? "border-danger" : "border-ink/10"}`}>
        <h2 id="policy" className="font-semibold">The university&apos;s AI-assistance rule</h2>
        <p className="mt-1 text-sm">
          {aiPolicy.aiBlocked ? "AI assistance is not allowed for this document. Uniplanr will not write it for you; you can use the template and write it yourself."
            : aiPolicy.level === "restricted" ? "AI assistance is restricted for this document." : aiPolicy.level === "allowed" ? "AI assistance is allowed for this document." : "The university has not stated a rule. Check its guidance before you submit."}
          {aiPolicy.note ? ` “${aiPolicy.note}”` : ""}
        </p>
        {aiPolicy.mustAcknowledge && (
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" /> I have read this rule and I will follow it.</label>
        )}
      </section>
      <p className="rounded-xl bg-brand/20 p-4 text-sm" role="note">{notice}</p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={go} loading={pending} disabled={!ack}>{existingProjectId ? "Continue writing" : "Start"}</Button>
      </div>
      {templates.length > 0 && (
        <details className="rounded-xl border border-ink/10 p-4"><summary className="cursor-pointer font-semibold">Free template and guidance</summary>
          {templates.map((t) => <div key={t.id} className="mt-3"><p className="text-sm font-medium">{t.title}</p><pre className="mt-1 whitespace-pre-wrap text-sm text-ink/80">{t.body}</pre></div>)}
        </details>
      )}
    </div>
  );
}
