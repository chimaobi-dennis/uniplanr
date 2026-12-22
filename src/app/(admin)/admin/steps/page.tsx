import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { getGuides } from "@/modules/guides";
import { P } from "../catalog/_lib/permissions";
import { stepsWithoutSource } from "../catalog/_lib/steps";
import { createStep, createTrack, generateSteps, importLegacy } from "./actions";
import Link from "next/link";
import { Badge, Card, Field, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function StepsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const guides = getGuides();
  const [, q, tracks, templates] = await Promise.all([guardPage(P.stepsEdit), searchParams, guides.listTracks(), guides.listTemplates()]);
  const nosrc = new Set(stepsWithoutSource(templates));
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title="Step builder" sub="Tracks and steps are data. AI output is always a draft." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      {sp1(q.imported) && <p className="mb-3 rounded bg-green-50 px-3 py-2 text-sm">Imported {sp1(q.imported)} legacy steps as drafts ({sp1(q.dropped)} legacy/credential fields dropped).</p>}
      {sp1(q.generated) && <p className="mb-3 rounded bg-green-50 px-3 py-2 text-sm">{sp1(q.generated)} draft steps generated. Review each before publishing.</p>}
      {tracks.sort((a, b) => a.order - b.order).map((t) => (
        <Card key={t.id} title={`${t.name}${t.gating.entitlement ? ` · needs ${t.gating.entitlement}` : ""}`}>
          <Table head={["Order", "Step", "Type", "Scope", "Version", "Status", "Source"]}>
            {templates.filter((x) => x.trackKey === t.key).sort((a, b) => a.order - b.order).map((x) => (
              <tr key={x.id}><td className="px-2 py-2">{x.order}</td><td className="px-2 py-2"><Link className="underline" href={`/admin/steps/${x.id}`}>{x.title}</Link></td><td className="px-2 py-2">{x.stepType}</td><td className="px-2 py-2">{x.scope.level}/{x.scope.mode}</td><td className="px-2 py-2">v{x.version}</td>
                <td className="px-2 py-2"><Badge tone={x.status === "published" ? "good" : "warn"}>{x.status}</Badge></td><td className="px-2 py-2">{nosrc.has(x.key) ? <Badge tone="warn">no source</Badge> : "ok"}</td></tr>
            ))}
          </Table>
        </Card>
      ))}
      <div className="mb-4 grid grid-cols-2 gap-4">
        <Card title="New step">
          <Form action={createStep} className="space-y-2">
            <select name="trackKey" required className={input} aria-label="Track" defaultValue="">{[<option key="" value="" disabled>Track…</option>, ...tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)]}</select>
            <Field label="Title"><input name="title" required minLength={2} className={input} /></Field>
            <Field label="Type"><select name="stepType" className={input} defaultValue="information">{["information", "document", "form", "payment", "registration", "program", "admission", "verification", "appointment", "research", "decision"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Summary (optional)"><input name="summary" className={input} /></Field>
            <SubmitButton className={btnPrimary}>Create draft step</SubmitButton>
            <p className="text-xs text-neutral-600">Opens the builder. The step stays a draft until a manager publishes it.</p>
          </Form>
        </Card>
        <Card title="New track">
          <Form action={createTrack} className="space-y-2">
            <Field label="Name"><input name="name" required minLength={2} className={input} placeholder="Residence permit" /></Field>
            <Field label="Key (optional)" hint="lower-case letters, digits, - or _"><input name="key" className={input} /></Field>
            <Field label="Needs entitlement (optional)"><input name="entitlement" className={input} placeholder="scholarshipMatching" /></Field>
            <label className="block text-sm"><input type="checkbox" name="requiresAcceptedOffer" /> Unlocks once an offer is accepted</label>
            <SubmitButton className={btnPrimary}>Create track</SubmitButton>
          </Form>
        </Card>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Card title="Generate with AI (draft only)">
          <Form action={generateSteps} className="space-y-2">
            <select name="trackKey" className={input} aria-label="Track">{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
            <Field label="Prompt"><textarea name="prompt" rows={3} required minLength={5} className={input} placeholder="Create the residence-permit track for non-EU students" /></Field>
            <Field label="Source URL (optional)"><input name="sourceUrl" type="url" className={input} /></Field>
            <Field label="Or paste source text"><textarea name="sourceText" rows={3} className={input} /></Field>
            <SubmitButton className={btnPrimary}>Generate drafts</SubmitButton>
          </Form>
        </Card>
        <Card title="Import legacy step JSON">
          <Form action={importLegacy} className="space-y-2">
            <select name="trackKey" className={input} aria-label="Track">{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
            <textarea name="json" rows={6} required className={`${input} font-mono`} aria-label="Legacy JSON" />
            <p className="text-xs text-neutral-600">Livewire handlers are dropped. Portal-login (externalAccount) blocks and credential fields are never imported.</p>
            <SubmitButton className={btn}>Import as drafts</SubmitButton>
          </Form>
        </Card>
      </div>
    </main>
  );
}
