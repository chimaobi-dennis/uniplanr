"use client";

import { useState, type ReactNode } from "react";
import { Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, Input, Select, Switch, Textarea } from "@/components/ui/field";
import { BottomSheet, Dialog, Sheet } from "@/components/ui/dialog";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
import { DataTable } from "@/components/ui/data-table";
import { MessageBubble } from "@/components/chat/message-bubble";
import { StreamingText } from "@/components/chat/streaming-text";
import { ToolCard } from "@/components/chat/tool-card";
import { SidePanel } from "@/components/chat/side-panel";
import { SuggestedReplies } from "@/components/chat/suggested-replies";
import { UsageMeter } from "@/components/chat/usage-meter";
import { Composer } from "@/components/chat/composer";
import { ChatShell } from "@/components/shells/chat-shell";
import { StudentShell } from "@/components/shells/student-shell";
import { AdminShell } from "@/components/shells/admin-shell";
import { StepCard } from "@/components/step/step-card";
import { ProgressRing } from "@/components/display/progress-ring";
import { EditionBadge } from "@/components/display/edition-badge";
import { DeadlineTimeline } from "@/components/display/deadline-timeline";
import { UpgradePrompt } from "@/components/display/upgrade-prompt";
import { ProgramCard } from "@/components/programs/program-card";
import { setConsent } from "@/components/display/consent-banner";
import { samplePrograms } from "@/lib/sample-programs";
import { demoRows, demoStep } from "./fixtures";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="space-y-4 border-t border-ink/10 py-8">
      <h2 id={`${id}-h`} className="font-display text-2xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export function KitchenSink() {
  const { toast } = useToast();
  const [dlg, setDlg] = useState<"center" | "sheet" | "bottom" | null>(null);
  const [sw, setSw] = useState(true);
  const [sel, setSel] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>(["e1"]);
  const [chat, setChat] = useState<string[]>(["Hi! What did you study?"]);
  const now = new Date("2027-01-05T12:00:00Z");

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold">Design system</h1>
      <p className="mt-2 text-muted">Dev-only kitchen sink. Every component below is rendered from plain props.</p>

      <Section id="buttons" title="Buttons, badges, tooltip">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button><Button variant="dark">Dark</Button><Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button><Button variant="danger">Danger</Button><Button loading>Saving</Button><Button disabled>Disabled</Button>
          <ButtonLink href="/" variant="outline" size="sm">Link button</ButtonLink>
          <Tooltip label="Hints appear on focus too"><Button variant="outline" size="sm">Hover or focus me</Button></Tooltip>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["neutral", "brand", "success", "warning", "danger", "info"] as const).map((t) => <Badge key={t} tone={t}>{t}</Badge>)}
          <EditionBadge intake="Autumn 2027" status="open" />
        </div>
      </Section>

      <Section id="forms" title="Form controls">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" hint="As on your passport" required />
          <Input label="Email" type="email" error="Enter a valid email address" defaultValue="not-an-email" />
          <Select label="Degree" placeholder="Choose…" options={[{ value: "b", label: "Bachelor" }, { value: "m", label: "Master" }]} />
          <Textarea label="About you" rows={3} />
          <Checkbox label="I have an IELTS score" hint="We use it for eligibility only" />
          <Switch label="Email reminders" checked={sw} onCheckedChange={setSw} />
        </div>
      </Section>

      <Section id="overlays" title="Dialog, sheet, bottom sheet, toast">
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => setDlg("center")}>Dialog</Button>
          <Button variant="outline" onClick={() => setDlg("sheet")}>Sheet</Button>
          <Button variant="outline" onClick={() => setDlg("bottom")}>Bottom sheet</Button>
          <Button variant="outline" onClick={() => toast({ tone: "success", title: "Saved", body: "Your profile was updated." })}>Toast</Button>
          <Button variant="outline" onClick={() => setConsent("denied")}>Reset consent (denies)</Button>
        </div>
        <Dialog open={dlg === "center"} onClose={() => setDlg(null)} title="Remove programme?" description="You can add it again later." footer={<><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button variant="danger" onClick={() => setDlg(null)}>Remove</Button></>}>
          Removing it also removes its steps that you have not started.
        </Dialog>
        <Sheet open={dlg === "sheet"} onClose={() => setDlg(null)} title="Filters">Filter controls go here.</Sheet>
        <BottomSheet open={dlg === "bottom"} onClose={() => setDlg(null)} title="Your plan">Plan summary on mobile.</BottomSheet>
      </Section>

      <Section id="tabs" title="Tabs, skeleton, empty state">
        <Tabs label="Demo tabs" items={[{ id: "a", label: "Overview", content: <p className="text-sm">Overview content</p> }, { id: "b", label: "Documents", content: <p className="text-sm">Documents content</p> }, { id: "c", label: "Disabled", content: null, disabled: true }]} />
        <div className="grid gap-4 sm:grid-cols-2"><SkeletonText lines={3} /><Skeleton className="h-24" /></div>
        <EmptyState icon={<Inbox size={22} />} title="No documents yet" body="Start with your CV; we will guide you." action={<Button size="sm">Create document</Button>} />
        <EmptyState tone="error" title="Couldn’t load programmes" body="Check your connection and try again." action={<Button size="sm" variant="outline">Retry</Button>} />
      </Section>

      <Section id="table" title="DataTable">
        <DataTable
          caption="Programmes"
          rows={demoRows}
          rowId={(r) => r.id}
          selectable selected={sel} onSelectedChange={setSel}
          pageSize={3}
          onExportCsv={(csv) => toast({ title: "CSV ready", body: `${csv.split("\r\n").length - 1} rows` })}
          columns={[
            { key: "name", header: "Programme", sortable: true },
            { key: "uni", header: "University", sortable: true },
            { key: "fee", header: "Fee (SEK)", sortable: true, align: "right" },
            { key: "status", header: "Status", cell: (r) => <Badge tone={r.status === "open" ? "success" : "neutral"}>{r.status}</Badge> },
          ]}
        />
      </Section>

      <Section id="display" title="Programme, deadlines, progress, upgrade">
        <ul className="grid gap-4 sm:grid-cols-2">
          <ProgramCard p={samplePrograms[0]} layout="grid" edition={{ intake: "Autumn 2027", status: "open" }} />
          <ProgramCard p={samplePrograms[1]} layout="grid" />
        </ul>
        <div className="grid gap-8 sm:grid-cols-[auto_1fr]">
          <ProgressRing value={62} label="Admission plan" size={96} />
          <DeadlineTimeline now={now} items={[
            { id: "1", title: "Submit portal application", at: "2027-01-15T23:59:00+01:00", timeZone: "Europe/Stockholm", track: "Admission" },
            { id: "2", title: "Upload transcripts", at: "2027-01-01T12:00:00Z", timeZone: "Europe/Stockholm", track: "Admission" },
            { id: "3", title: "Create account", at: "2026-12-01T12:00:00Z", timeZone: "UTC", done: true },
          ]} />
        </div>
        <UpgradePrompt title="Unlock scholarship matching" planName="Pro" body="See every scholarship you qualify for, with dates." ctaHref="/upgrade" />
      </Section>

      <Section id="step" title="StepCard (renders the contract block union)">
        <StepCard
          step={demoStep}
          documentLabels={{ sop: "Statement of purpose", cv: "CV" }}
          documentStates={{ cv: "ready" }}
          programmes={[{ editionId: "e1", label: "Aquatic Ecology", subtitle: "Example University" }, { editionId: "e2", label: "Data Science", subtitle: "Sample Institute" }]}
          programmeSelection={picked}
          onProgrammeSelectionChange={setPicked}
          actions={{ mark_done: () => toast({ title: "Marked done" }), ask_uniplanr: () => toast({ title: "Asking Uniplanr…" }), write_document: () => toast({ title: "Opening writer…" }) }}
          onSubmitForm={() => toast({ tone: "success", title: "Saved" })}
        />
      </Section>

      <Section id="usage" title="Usage meters">
        <div className="grid gap-4 sm:grid-cols-3">
          <UsageMeter label="AI help this month" used={42} limit={100} resetsLabel="Resets 1 Feb" />
          <UsageMeter label="Documents" used={3} limit={3} unit="documents" />
          <UsageMeter label="Revisions" used={4} limit={null} unit="so far" />
        </div>
      </Section>

      <Section id="chat" title="ChatShell (side panel becomes a bottom sheet below lg)">
        <div className="h-[32rem] overflow-hidden rounded-3xl border border-ink/10">
          <ChatShell
            title="Chat with Uniplanr"
            messages={<>
              {chat.map((m, i) => <MessageBubble key={i} role={i % 2 === 0 ? "assistant" : "user"} sources={i === 0 ? [{ label: "Admissions guide", href: "https://example.com" }] : undefined}>{m}</MessageBubble>)}
              <MessageBubble role="assistant" pending><StreamingText text="Let me check the deadlines for" streaming /></MessageBubble>
              <ToolCard title="Found 3 programmes" status="done"><p>Aquatic Ecology · Data Science · Urban Planning</p></ToolCard>
            </>}
            suggestions={<SuggestedReplies options={["Biology", "Computer science"]} onSelect={(t) => setChat((c) => [...c, t])} />}
            composer={<Composer onSend={(t) => setChat((c) => [...c, t])} />}
            panel={<SidePanel title="Your plan"><ProgressRing value={30} label="Plan progress" /><UsageMeter label="AI help" used={20} limit={100} /></SidePanel>}
          />
        </div>
      </Section>

      <Section id="shells" title="StudentShell and AdminShell (framed)">
        <div className="h-96 overflow-auto rounded-3xl border border-ink/10">
          <StudentShell activeHref="/app/plan" nav={[{ label: "Plan", href: "/app/plan" }, { label: "Chat", href: "/app/chat" }, { label: "Documents", href: "/app/documents" }]}><p>Student content</p></StudentShell>
        </div>
        <div className="h-72 overflow-auto rounded-3xl border border-ink/10">
          <AdminShell title="Programmes" activeHref="/admin/programs" groups={[{ heading: "Catalogue", items: [{ label: "Programmes", href: "/admin/programs" }, { label: "Review queue", href: "/admin/review", badge: "12" }] }]} actions={<Button size="sm" variant="outline">Export</Button>}><p>Admin content</p></AdminShell>
        </div>
      </Section>
    </div>
  );
}
