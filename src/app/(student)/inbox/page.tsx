import Link from "next/link";
import { getNotifications } from "@/modules/notifications";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { markInboxReadAction } from "../_actions";
import { loadStudent } from "../_lib/context";

export const metadata = { title: "Inbox · Uniplanr" };

export default async function InboxPage() {
  const { userId } = await loadStudent("/inbox");
  const items = (await getNotifications().listInbox(userId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unread = items.filter((i) => !i.readAt).length;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between"><h1 className="font-display text-2xl font-semibold">Inbox {unread > 0 && <Badge tone="brand">{unread} new</Badge>}</h1>
        {unread > 0 && <form action={async () => { "use server"; await markInboxReadAction(); }}><Button type="submit" variant="outline" size="sm">Mark all read</Button></form>}</div>
      {items.length === 0 ? <p className="text-sm text-muted">Nothing here yet. Reminders and updates from your plan show up here.</p> : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.id} className={`rounded-2xl border p-4 ${i.readAt ? "border-ink/10" : "border-ink bg-brand/10"}`}>
              <p className="font-semibold">{i.title}</p><p className="text-sm">{i.body}</p>
              <div className="mt-1 flex items-center gap-3 text-xs text-muted"><time dateTime={i.createdAt}>{i.createdAt.slice(0, 10)}</time>{i.actionUrl && <Link className="font-semibold underline" href={i.actionUrl}>{i.actionLabel ?? "Open"}</Link>}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
