import { Skeleton, SkeletonRegion } from "../ui/skeleton";
import { cn } from "../ui/cn";

/**
 * Page-level skeletons that mirror the real layout of each screen.
 * Use them from `loading.tsx` in each route group. No spinners, ever.
 */

function Bar({ w = "w-full", h = "h-4", className }: { w?: string; h?: string; className?: string }) {
  return <Skeleton className={cn(h, w, className)} />;
}

function Heading({ withAction = false }: { withAction?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="space-y-2">
        <Bar h="h-8" w="w-64" />
        <Bar w="w-96 max-w-full" />
      </div>
      {withAction && <Bar h="h-10" w="w-28" className="rounded-full" />}
    </div>
  );
}

export function ProgramCardSkeleton() {
  return (
    <div className="space-y-3 rounded-2xl border border-ink/10 bg-white p-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Bar w="w-3/4" />
          <Bar w="w-1/2" h="h-3" />
        </div>
      </div>
      <Bar h="h-3" />
      <Bar h="h-3" w="w-5/6" />
      <div className="flex gap-2 pt-1">
        <Bar h="h-6" w="w-16" className="rounded-full" />
        <Bar h="h-6" w="w-20" className="rounded-full" />
      </div>
    </div>
  );
}

export function ProgramListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <SkeletonRegion label="Loading programmes" className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <Heading />
      <div className="flex flex-wrap gap-3">
        <Bar h="h-10" w="w-72 max-w-full" className="rounded-xl" />
        <Bar h="h-10" w="w-32" className="rounded-xl" />
        <Bar h="h-10" w="w-32" className="rounded-xl" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: count }, (_, i) => (
          <ProgramCardSkeleton key={i} />
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function ProgramDetailSkeleton() {
  return (
    <SkeletonRegion label="Loading programme" className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="size-16 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <Bar h="h-8" w="w-2/3" />
            <Bar w="w-1/3" />
          </div>
        </div>
        <Skeleton className="h-40 w-full" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2">
            <Bar h="h-6" w="w-48" />
            <Bar />
            <Bar w="w-11/12" />
            <Bar w="w-2/3" />
          </div>
        ))}
      </div>
      <aside className="space-y-3 rounded-2xl border border-ink/10 bg-white p-5">
        <Bar h="h-6" w="w-32" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex justify-between">
            <Bar w="w-24" h="h-3" />
            <Bar w="w-16" h="h-3" />
          </div>
        ))}
        <Bar h="h-11" className="mt-2 rounded-full" />
      </aside>
    </SkeletonRegion>
  );
}

export function StudentDashboardSkeleton() {
  return (
    <SkeletonRegion label="Loading your dashboard" className="space-y-8 p-4 md:p-8">
      <Heading />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-4 rounded-2xl border border-ink/10 bg-white p-5">
            <Skeleton className="size-16 rounded-full" />
            <div className="flex-1 space-y-2">
              <Bar w="w-2/3" />
              <Bar h="h-3" w="w-1/2" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-3">
          <Bar h="h-6" w="w-40" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-white p-4">
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Bar w="w-1/2" />
                <Bar h="h-3" w="w-3/4" />
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-3">
          <Bar h="h-6" w="w-32" />
          {[0, 1, 2].map((i) => (
            <Bar key={i} h="h-14" className="rounded-2xl" />
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function PlanBoardSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <SkeletonRegion label="Loading your plan" className="space-y-6 p-4 md:p-8">
      <Heading withAction />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: columns }, (_, c) => (
          <div key={c} className="w-72 shrink-0 space-y-3 rounded-2xl bg-ink/5 p-3">
            <Bar h="h-5" w="w-32" />
            {Array.from({ length: 3 - (c % 2) }, (_, i) => (
              <div key={i} className="space-y-2 rounded-xl border border-ink/10 bg-white p-4">
                <Bar w="w-3/4" />
                <Bar h="h-3" w="w-1/2" />
                <Bar h="h-5" w="w-20" className="rounded-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function ChatSkeleton() {
  return (
    <SkeletonRegion label="Loading chat" className="flex h-full min-h-[24rem] flex-col">
      <div className="flex-1 space-y-5 p-4 md:p-8">
        <div className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="w-full max-w-md space-y-2">
            <Bar />
            <Bar w="w-5/6" />
          </div>
        </div>
        <div className="ml-auto w-full max-w-sm space-y-2">
          <Bar className="rounded-2xl" h="h-10" />
        </div>
        <div className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="w-full max-w-lg space-y-2">
            <Bar />
            <Bar w="w-11/12" />
            <Bar w="w-2/3" />
          </div>
        </div>
      </div>
      <div className="border-t border-ink/10 p-4">
        <Bar h="h-12" className="rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}

export function DocumentsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <SkeletonRegion label="Loading documents" className="space-y-6 p-4 md:p-8">
      <Heading withAction />
      <div className="divide-y divide-ink/10 rounded-2xl border border-ink/10 bg-white">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 p-4">
            <Skeleton className="size-10 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Bar w="w-1/3" />
              <Bar h="h-3" w="w-1/4" />
            </div>
            <Bar h="h-6" w="w-20" className="rounded-full" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function AdminTableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <SkeletonRegion label="Loading table" className="space-y-4 p-4">
      <Heading withAction />
      <div className="flex gap-3">
        <Bar h="h-9" w="w-64" className="rounded-lg" />
        <Bar h="h-9" w="w-28" className="rounded-lg" />
      </div>
      <div className="overflow-hidden rounded-xl border border-ink/10 bg-white">
        <div className="grid gap-4 border-b border-ink/10 bg-ink/5 p-3" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {Array.from({ length: cols }, (_, i) => (
            <Bar key={i} h="h-3" w="w-2/3" />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="grid gap-4 border-b border-ink/5 p-3 last:border-0" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {Array.from({ length: cols }, (_, c) => (
              <Bar key={c} h="h-3" w={c === 0 ? "w-3/4" : "w-1/2"} />
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function AdminFormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <SkeletonRegion label="Loading form" className="max-w-2xl space-y-5 p-4">
      <Heading />
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="space-y-2">
          <Bar h="h-3" w="w-24" />
          <Bar h={i % 3 === 2 ? "h-24" : "h-10"} className="rounded-xl" />
        </div>
      ))}
      <div className="flex gap-3 pt-2">
        <Bar h="h-10" w="w-28" className="rounded-full" />
        <Bar h="h-10" w="w-20" className="rounded-full" />
      </div>
    </SkeletonRegion>
  );
}

export function StepBuilderSkeleton() {
  return (
    <SkeletonRegion label="Loading step builder" className="grid gap-4 p-4 lg:grid-cols-[260px_1fr_300px]">
      <div className="space-y-2">
        <Bar h="h-6" w="w-24" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Bar key={i} h="h-12" className="rounded-xl" />
        ))}
      </div>
      <div className="space-y-4 rounded-2xl border border-ink/10 bg-white p-5">
        <Bar h="h-7" w="w-1/2" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2 rounded-xl border border-ink/10 p-4">
            <Bar h="h-4" w="w-32" />
            <Bar />
            <Bar w="w-2/3" />
          </div>
        ))}
      </div>
      <div className="space-y-3 rounded-2xl border border-ink/10 bg-white p-5">
        <Bar h="h-5" w="w-28" />
        {[0, 1, 2, 3].map((i) => (
          <Bar key={i} h="h-9" className="rounded-lg" />
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function AuthFormSkeleton() {
  return (
    <SkeletonRegion label="Loading" className="mx-auto w-full max-w-sm space-y-4 px-4 py-16">
      <Bar h="h-8" w="w-2/3" />
      <Bar h="h-11" className="rounded-xl" />
      <Bar h="h-11" className="rounded-xl" />
      <Bar h="h-11" className="rounded-full" />
    </SkeletonRegion>
  );
}
