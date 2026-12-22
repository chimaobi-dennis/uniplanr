import { Suspense } from "react";
import { StudentDashboardSkeleton } from "@/components/skeletons";
import { ToastProvider } from "@/components/ui/toast";
import { StudentNav } from "./_components/nav";
import { loadStudent } from "./_lib/context";

async function Chrome({ children }: { children: React.ReactNode }) {
  const { unread } = await loadStudent();
  return (
    <>
      <StudentNav badges={unread} />
      <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-12">{children}</main>
    </>
  );
}

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <Suspense fallback={<StudentDashboardSkeleton />}>
        <Chrome>{children}</Chrome>
      </Suspense>
    </ToastProvider>
  );
}
