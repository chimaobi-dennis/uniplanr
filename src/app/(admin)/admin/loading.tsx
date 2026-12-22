import { Skeleton } from "@/components/ui/skeleton";

/** Shown at once while an admin page's data loads (the sidebar stays put): no blank wait after a click. */
export default function AdminLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-3 gap-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
