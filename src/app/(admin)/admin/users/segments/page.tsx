import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { getAdminRuntime } from "@/modules/admin";
import { ActionForm, Card, Field, Notice, PageHeader, ReasonField, Select, Table, Td, TextArea, one, type SP } from "../../../_ui";
import { segmentSend } from "../actions";

export default async function SegmentsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage("users.bulk_message");
  const sp = await searchParams;
  const preview = one(sp.channel) ? await getAdminRuntime().users.resolveSegment({ plan: (one(sp.plan) || undefined) as never, country: one(sp.country) || undefined }, one(sp.channel) as "email") : null;
  return (
    <>
      <PageHeader title="Segment message" desc="Always dry-run first. Consent, plan gates and suspended accounts are excluded automatically." />
      <Notice sp={sp as { ok?: string; error?: string }} />
      {preview && <Card title="Last preview" className="mb-4"><p className="text-sm">{preview.recipients.length} recipients · suppressed: {preview.suppressed.noConsent} no consent, {preview.suppressed.planGate} plan gate, {preview.suppressed.suspended} suspended/pending.</p>
        <Table head={["Sample"]}>{preview.recipients.slice(0, 5).map((u) => <tr key={u.id}><Td>{u.name}</Td></tr>)}</Table></Card>}
      <ActionForm title="Compose" button="Run" action={segmentSend}>
        <div className="grid grid-cols-3 gap-3"><Select label="Channel" name="channel" options={["email", "in_app", "sms"]} /><Select label="Plan" name="plan" options={["free", "pro", "premium"]} allowEmpty="Any" /><Field label="Country" name="country" /></div>
        <Field label="Subject" name="subject" /><TextArea label="Body" name="body" required />
        <Select label="Mode" name="mode" options={[{ value: "dry", label: "Dry run (nothing is sent)" }, { value: "send", label: "Send for real" }]} /><ReasonField />
      </ActionForm>
    </>
  );
}
