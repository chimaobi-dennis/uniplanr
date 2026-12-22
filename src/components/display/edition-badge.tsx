import { Badge, type BadgeTone } from "@/components/ui/badge";

export type EditionStatus = "open" | "upcoming" | "closed" | "unverified" | "archived";
const map: Record<EditionStatus, { label: string; tone: BadgeTone }> = {
  open: { label: "Applications open", tone: "success" },
  upcoming: { label: "Opens soon", tone: "info" },
  closed: { label: "Closed", tone: "neutral" },
  unverified: { label: "Unverified", tone: "warning" },
  archived: { label: "Archived", tone: "neutral" },
};

/** Intake + status for one programme edition, e.g. "Autumn 2027 · Applications open". */
export function EditionBadge({ intake, status }: { intake: string; status: EditionStatus }) {
  const m = map[status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone="neutral">{intake}</Badge>
      <Badge tone={m.tone}>{m.label}</Badge>
    </span>
  );
}
