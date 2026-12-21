import { CheckCircle2, Circle, TriangleAlert } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { daysUntil, formatDeadline } from "./format";

export type TimelineItem = { id: string; title: string; at: string; timeZone: string; done?: boolean; track?: string };

/** Chronological list; deadlines are shown in the institution's time zone. `now` is injectable for tests. */
export function DeadlineTimeline({ items, now = new Date(), label = "Upcoming deadlines" }: { items: TimelineItem[]; now?: Date; label?: string }) {
  const sorted = [...items].sort((a, b) => +new Date(a.at) - +new Date(b.at));
  return (
    <ol aria-label={label} className="relative space-y-4 border-l border-ink/15 pl-6">
      {sorted.map((it) => {
        const d = daysUntil(it.at, now);
        const overdue = !it.done && d < 0;
        const Icon = it.done ? CheckCircle2 : overdue ? TriangleAlert : Circle;
        return (
          <li key={it.id} className="relative">
            <span className={cn("absolute -left-[2.15rem] grid size-6 place-items-center rounded-full bg-white", overdue ? "text-danger" : it.done ? "text-success" : "text-ink")}>
              <Icon size={18} aria-hidden />
            </span>
            <p className={cn("text-sm font-semibold", it.done && "text-muted line-through")}>{it.title}</p>
            <p className="text-xs text-muted">
              <time dateTime={it.at}>{formatDeadline(it.at, it.timeZone)}</time>
              {it.track && <> · {it.track}</>}
              {!it.done && <> · <span className={overdue ? "font-semibold text-danger" : ""}>{overdue ? `${-d} day${d === -1 ? "" : "s"} overdue` : d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`}</span></>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
