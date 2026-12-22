import { loadStudent } from "../_lib/context";
import { listActivity } from "../_lib/store";

export const metadata = { title: "Activity · Uniplanr" };
const WHO = { student: "You", advisor: "Your advisor", system: "Uniplanr" } as const;

export default async function ActivityPage() {
  const { userId } = await loadStudent("/activity");
  const items = await listActivity(userId);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Activity</h1>
      <p className="text-sm text-muted">Who changed what in your plan.</p>
      {items.length === 0 ? <p className="text-sm text-muted">No changes yet.</p> : (
        <ol className="space-y-3">{items.map((a) => (
          <li key={a.id} className="border-l-2 border-ink/20 pl-3"><p className="text-sm"><strong>{a.actorName ?? WHO[a.actor]}</strong> {a.action[0].toLowerCase() + a.action.slice(1)}</p>
            <time dateTime={a.at} className="text-xs text-muted">{new Date(a.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</time></li>
        ))}</ol>
      )}
    </div>
  );
}
